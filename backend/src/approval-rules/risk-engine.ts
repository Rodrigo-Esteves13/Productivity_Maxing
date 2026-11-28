import { roundTo } from '../common/round.util';
import type {
  ApprovalRounding,
  ApprovalRules,
  ApprovalTrack,
  CourseRisk,
  CourseRiskInput,
  RiskComponentInput,
  RiskLevel,
  RiskReason,
  RiskReasonCode,
} from './approval-rules.types';
import { describeCustomRule, evaluateCustomRules } from './custom-rules';
import {
  ASSUMED_COMPONENT_SHARE,
  modelPassPct,
  passCeilingPct,
} from './pass-probability';

// Pure engine for the risk of failing (N45-N47). No Nest or Prisma: it receives
// the already resolved rules and the course data and returns the verdict.
//
// Model:
// - Weights are absolute percentages over max(100, sum of weights): a single
//   assessed 70% leaves 30% to assess; 30+30 assessed leave 40%.
//   It is only settled (final grade decided) with 100% assessed. Sums above
//   100 are divided by the sum.
// - Core (dominates the score): the minimum average that must be obtained on the
//   remaining weight, measured on the scale (difficulty), plus the distance
//   between that minimum and the average already shown (weighted by the fraction
//   already assessed).
// - Hard rules (component below the minimum, too many below the secondary
//   threshold, custom user rules over what is already assessed), a settled final
//   grade below the pass mark or an impossible target on the remaining weight
//   decide continuous assessment: the single 100% test starts to count
//   (exam, then resit). With a test the risk is "high" (depends on one
//   attempt), never "extreme" just because of that; with no test it is a failure.
// - Severity from grades: if the grade needed on the rest is far above what is
//   realistic (>= SEVERE_NEED_SCALE_RATIO of the scale, impossible, or settled
//   below the pass mark) and the shown average is well below the pass mark, the
//   risk is "extreme" even with exam and resit (e.g. 6 on 70% with 30% to
//   assess). A violated hard rule with little weight assessed stays "high".
// - Weight to assess below SETTLED_SHARE_TOLERANCE counts as settled
//   (33.33 x3 = 99.99 settles the final grade).
// - Secondary signals (study, absences, postponements) add little and are capped.
//   The teacher scales with the risk that already exists: alone it never decides.
//
// Pessimism (N47): while there is weight to assess there is never certainty. The
// chance of passing comes from a simulation (pass-probability.ts) that counts the
// risk of each future component falling below the minimum, spending the quota of
// the secondary threshold or being failed for external reasons, with a ceiling
// that drops with the weight to assess. The score never goes below the model
// chance of failing, and the REMAINING_UNCERTAINTY reason explains the residual
// risk.
//
// Reason params (fixed names, the UI already translates with them; numbers with 1 decimal):
//   COMPONENT_BELOW_MIN              label, grade, min
//   TOO_MANY_BELOW_SECOND_THRESHOLD  count, threshold, max
//   IMPOSSIBLE_ON_REMAINING          needed, remaining
//   HIGH_NEED_ON_REMAINING           needed, remaining
//   LOW_AVERAGE_SO_FAR               average, passMark
//   LOW_STUDY_TIME                   studied, estimated (minutes)
//   ABSENCE_NEAR_LIMIT               share, limit (percentages)
//   ABSENCE_OVER_LIMIT               share, limit (percentages)
//   POSTPONED_TASKS                  count
//   TEACHER_HISTORY_LOWER            teacher, withTeacher, others (on the course scale)
//   CUSTOM_RULE_VIOLATED             rule (describeCustomRule text, one per rule)
//   ONLY_EXAM_TRACK_LEFT             track (EXAM or RESIT, the remaining test)
//   REMAINING_UNCERTAINTY            remaining (%), count (estimated), min, second, max
//   REMAINING_UNCERTAINTY_MIN        remaining (%), count, min (no threshold quota)
//   REMAINING_UNCERTAINTY_BASIC      remaining (%), count (no minimum/threshold in the rules)
//
// LOW_AVERAGE_SO_FAR.average rounds down (1 decimal) so that it never shows an
// average equal to the pass mark while saying it is below (9.96 -> 9.9).
//
// Teacher: avgWithTeacher and avgOthers arrive normalized 0-1 (fraction of the
// scale), not as grade values. The difference is compared directly as a fraction
// of the scale; in the params they are converted to the course scale.

/** Percentage base. */
const PERCENT = 100;
/** Floating-point tolerance (9.4999999999 counts as 9.5). */
const FLOAT_EPSILON = 1e-9;
/** Half a unit: the "half up" rounding boundary. */
const HALF_UNIT = 0.5;
/** Decimal places of the returned numbers and of the params. */
const DISPLAY_DECIMALS = 1;
/**
 * Weight to assess (0-1 fraction) that still counts as settled: weights such as
 * 33.33 x3 add up to 99.99 and cannot leave 0.01% "to assess".
 */
const SETTLED_SHARE_TOLERANCE = 0.005;
/** Impact of the residual reason: 0, sorts after any concrete cause. */
const RESIDUAL_REASON_IMPACT = 0;

// Score e niveis.
const SCORE_MIN = 0;
const SCORE_MAX = 100;
const MEDIUM_MIN_SCORE = 25;
const HIGH_MIN_SCORE = 50;
const EXTREME_MIN_SCORE = 80;
/** From most to least severe; the first one that fits wins. */
const LEVEL_THRESHOLDS: readonly { minScore: number; level: RiskLevel }[] = [
  { minScore: EXTREME_MIN_SCORE, level: 'extreme' },
  { minScore: HIGH_MIN_SCORE, level: 'high' },
  { minScore: MEDIUM_MIN_SCORE, level: 'medium' },
  { minScore: SCORE_MIN, level: 'low' },
];

// Core: difficulty of the average needed on the remaining weight.
/** d = 1: exactly the raw pass mark (e.g. 9.5) is needed on the rest. */
const DIFFICULTY_AT_PASS = 1;
/** d = 2: the maximum grade is needed on everything that is left. */
const DIFFICULTY_AT_MAX = 2;
/**
 * Points per difficulty, piecewise linear, [d, points] pairs.
 * 0..1 = from the scale minimum to the pass mark; 1..2 = from the pass mark to the maximum.
 */
const NEED_DIFFICULTY_CURVE: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.5, 0],
  [0.8, 10],
  [DIFFICULTY_AT_PASS, 30],
  [1.5, 55],
  [DIFFICULTY_AT_MAX, 85],
];
/** A partir daqui a media necessaria vira razao (cobre todo o "medium"). */
const NEED_REASON_MIN_POINTS = MEDIUM_MIN_SCORE;
/** Distance needed - current average (fraction of the scale) that counts in full. */
const PERFORMANCE_GAP_FULL_SPAN_RATIO = 0.5;
/** Maximum points of that distance, multiplied by the fraction already assessed. */
const PERFORMANCE_GAP_MAX_POINTS = 20;
/** Core ceiling with continuous assessment still possible (below a decided failure). */
const OPEN_TRACK_MAX_POINTS = 95;

/**
 * Risk when continuous assessment is no longer enough, indexed by the number of
 * single 100% tests left (exam + resit). With none: failure (maximum). With a
 * test: "high" base plus the shortfall of the shown average, never "extreme"
 * just because of that. shortfallMaxPoints multiplies (pass - average)/pass and
 * the fraction already assessed.
 */
const FALLBACK_BY_SITTINGS: readonly {
  base: number;
  shortfallMaxPoints: number;
}[] = [
  { base: SCORE_MAX, shortfallMaxPoints: 0 },
  { base: 58, shortfallMaxPoints: 15 },
  { base: 50, shortfallMaxPoints: 15 },
];

// Severity from grades (overrides the single test ceiling).
/**
 * Needed on the rest, as a fraction of the scale, from which continuous
 * assessment stops being realistic (17/20). Impossible or settled below the pass
 * mark count as above everything.
 */
const SEVERE_NEED_SCALE_RATIO = 0.85;
/** Fraction of the scale at which the severe need reaches the top of the curve. */
const SEVERE_NEED_FULL_SCALE_RATIO = 1;
/**
 * Minimum distance (fraction of the scale) between the shown average and the raw
 * pass mark for severity to apply. Near the pass mark (e.g. 9.4 with 99%
 * assessed) the needed grade shoots up only because little weight is left, and
 * the single test is realistic.
 */
const SEVERE_MIN_AVERAGE_GAP_RATIO = 0.1;
/** Points per severe need, [fraction of the scale, points] pairs. */
const SEVERE_NEED_CURVE: readonly (readonly [number, number])[] = [
  [SEVERE_NEED_SCALE_RATIO, EXTREME_MIN_SCORE],
  [SEVERE_NEED_FULL_SCALE_RATIO, 88],
];
/** Extra points for the shortfall of the shown average (weightedShortfall). */
const SEVERE_SHORTFALL_MAX_POINTS = 7;
/** Severity ceiling with a test still ahead: below a decided failure. */
const SEVERE_MAX_POINTS = OPEN_TRACK_MAX_POINTS;

/** Single 100% tests, in the order the student uses them. */
const FALLBACK_TRACKS: readonly {
  track: ApprovalTrack;
  exists: (rules: ApprovalRules) => boolean;
}[] = [
  { track: 'EXAM', exists: (rules) => rules.hasExamTrack },
  { track: 'RESIT', exists: (rules) => rules.hasResitTrack },
];
/** Without exam or resit the track is still the only one there was. */
const NO_FALLBACK_TRACK: ApprovalTrack = 'CONTINUOUS';

// Secondary signals (small, capped).
/** Studied/estimated below this counts as little study. */
const LOW_STUDY_RATIO = 0.5;
const LOW_STUDY_MAX_POINTS = 8;
/** Use of the absence limit (absence/limit); from most to least severe. */
const ABSENCE_BANDS: readonly {
  minUsage: number;
  code: RiskReasonCode;
  points: number;
}[] = [
  { minUsage: 1, code: 'ABSENCE_OVER_LIMIT', points: 12 },
  { minUsage: 0.8, code: 'ABSENCE_NEAR_LIMIT', points: 6 },
];
const POSTPONED_MIN_COUNT = 2;
const POSTPONED_CAP_COUNT = 5;
const POSTPONED_POINTS_PER_TASK = 1.2;
/** Ceiling of the study + absences + postponements sum. */
const SECONDARY_MAX_POINTS = 20;
/** Teacher: minimum sample for the average with them to be informative. */
const TEACHER_MIN_SAMPLE = 3;
/** Minimum margin (0-1 fraction of the scale) between the other courses and this one. */
const TEACHER_MIN_GAP_RATIO = 0.075;
/** Margin (fraction of the scale) from which the signal counts in full. */
const TEACHER_FULL_GAP_RATIO = 0.25;
const TEACHER_MAX_POINTS = 5;
/** Existing risk at which the teacher weighs in full (below, less; 0 = nothing). */
const TEACHER_FULL_EFFECT_SCORE = HIGH_MIN_SCORE;
/** In an already passed course only absences still matter. */
const SIGNALS_RELEVANT_WHEN_PASSED: ReadonlySet<RiskReasonCode> =
  new Set<RiskReasonCode>(['ABSENCE_NEAR_LIMIT', 'ABSENCE_OVER_LIMIT']);

type ContinuousOutcome = 'open' | 'passed' | 'failed' | 'impossible';

interface GradedComponent {
  label: string;
  /** Fraction (0-1) of the total weight of the course. */
  share: number;
  grade: number;
}

interface CourseContext {
  rules: ApprovalRules;
  /** scaleMax - scaleMin. */
  span: number;
  /** Lowest raw grade that, rounded, reaches passMark (e.g. 9.5). */
  passRaw: number;
  gradedShare: number;
  /** No weight to assess: the final grade is already settled. */
  settled: boolean;
  /** Weighted average of only what has been assessed. */
  projected: number;
  /** Minimum average on the remaining weight (includes the per-component minimum). 0 if settled. */
  needed: number;
  finalPasses: boolean;
  violations: RiskReason[];
  graded: GradedComponent[];
  /** Fraction (0-1) of each missing component (real ones, plus the assumed ones). */
  remainingShares: number[];
}

interface ScoredReason extends RiskReason {
  /** Points the reason contributes; sorts the list. */
  impact: number;
}

interface CoreScore {
  points: number;
  reasons: ScoredReason[];
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const sum = (values: readonly number[]): number =>
  values.reduce((acc, value) => acc + value, 0);

const display = (value: number): number => roundTo(value, DISPLAY_DECIMALS);

const DISPLAY_FACTOR = 10 ** DISPLAY_DECIMALS;

/** Like display, but always downwards (never rises up to the pass mark). */
const displayFloor = (value: number): number =>
  Math.floor(value * DISPLAY_FACTOR + FLOAT_EPSILON) / DISPLAY_FACTOR;

/** Components still without a grade, with their real weights; the rest is assumed in slices. */
function remainingSharesOf(
  weighted: RiskComponentInput[],
  weightBase: number,
  remainingShare: number,
): number[] {
  if (remainingShare <= SETTLED_SHARE_TOLERANCE + FLOAT_EPSILON) return [];
  const known = weighted
    .filter((c) => c.grade === null || !Number.isFinite(c.grade))
    .map((c) => c.weightPct / weightBase);
  const unallocated = remainingShare - sum(known);
  if (unallocated <= SETTLED_SHARE_TOLERANCE + FLOAT_EPSILON) return known;
  const chunks = Math.ceil(
    unallocated / ASSUMED_COMPONENT_SHARE - FLOAT_EPSILON,
  );
  return [...known, ...Array<number>(chunks).fill(unallocated / chunks)];
}

const isPresent = <T>(value: T | null): value is T => value !== null;

const ROUNDERS: Record<ApprovalRounding, (value: number) => number> = {
  NONE: (value) => value,
  UP_TO_INTEGER_AT_HALF: (value) =>
    Math.floor(value + HALF_UNIT + FLOAT_EPSILON),
};

/** Lowest raw grade that passes after rounding. */
const LOWEST_PASSING_RAW: Record<
  ApprovalRounding,
  (passMark: number) => number
> = {
  NONE: (passMark) => passMark,
  UP_TO_INTEGER_AT_HALF: (passMark) =>
    Math.ceil(passMark - FLOAT_EPSILON) - HALF_UNIT,
};

/** Rounds a final grade according to the rules (9.5 -> 10 with half up). */
export function applyRounding(value: number, rules: ApprovalRules): number {
  return ROUNDERS[rules.rounding](value);
}

function interpolate(
  curve: readonly (readonly [number, number])[],
  x: number,
): number {
  const [firstX, firstY] = curve[0];
  const [lastX, lastY] = curve[curve.length - 1];
  if (x <= firstX) return firstY;
  if (x >= lastX) return lastY;
  const upper = curve.findIndex(([px]) => px >= x);
  const [x0, y0] = curve[upper - 1];
  const [x1, y1] = curve[upper];
  return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
}

function levelFor(score: number): RiskLevel {
  const match = LEVEL_THRESHOLDS.find((t) => score >= t.minScore);
  return match ? match.level : 'low';
}

function countBelow(graded: GradedComponent[], threshold: number): number {
  return graded.filter((g) => g.grade < threshold - FLOAT_EPSILON).length;
}

// Hard rules over the already assessed components.
function checkComponentMin(
  graded: GradedComponent[],
  rules: ApprovalRules,
): RiskReason | null {
  const min = rules.componentMinGrade;
  if (min === null) return null;
  const below = graded.filter((g) => g.grade < min - FLOAT_EPSILON);
  if (below.length === 0) return null;
  const worst = below.reduce((a, b) => (b.grade < a.grade ? b : a));
  return {
    code: 'COMPONENT_BELOW_MIN',
    params: {
      label: worst.label,
      grade: display(worst.grade),
      min: display(min),
    },
  };
}

function checkSecondThreshold(
  graded: GradedComponent[],
  rules: ApprovalRules,
): RiskReason | null {
  const { secondThreshold, maxBelowSecondThreshold } = rules;
  if (secondThreshold === null || maxBelowSecondThreshold === null) return null;
  const count = countBelow(graded, secondThreshold);
  if (count <= maxBelowSecondThreshold) return null;
  return {
    code: 'TOO_MANY_BELOW_SECOND_THRESHOLD',
    params: {
      count,
      threshold: display(secondThreshold),
      max: maxBelowSecondThreshold,
    },
  };
}

/**
 * Custom rules (custom-rules.ts), only over the already assessed components: one
 * reason per violated rule.
 */
function checkCustomRules(
  graded: GradedComponent[],
  rules: ApprovalRules,
): RiskReason[] {
  return evaluateCustomRules(graded, rules).map(({ rule }) => ({
    code: 'CUSTOM_RULE_VIOLATED',
    params: { rule: describeCustomRule(rule) },
  }));
}

type HardRuleCheck = (
  graded: GradedComponent[],
  rules: ApprovalRules,
) => RiskReason[];

/** Adapts a rule that gives at most one reason. */
const single =
  (
    check: (
      graded: GradedComponent[],
      rules: ApprovalRules,
    ) => RiskReason | null,
  ): HardRuleCheck =>
  (graded, rules) => {
    const reason = check(graded, rules);
    return reason ? [reason] : [];
  };

const HARD_RULE_CHECKS: readonly HardRuleCheck[] = [
  single(checkComponentMin),
  single(checkSecondThreshold),
  checkCustomRules,
];

/**
 * Minimum grade of each missing component: the per-component minimum and, if the
 * quota below the secondary threshold is already full, the threshold itself.
 */
function remainingComponentFloor(
  graded: GradedComponent[],
  rules: ApprovalRules,
): number {
  const { secondThreshold, maxBelowSecondThreshold } = rules;
  const quotaFull =
    secondThreshold !== null &&
    maxBelowSecondThreshold !== null &&
    countBelow(graded, secondThreshold) >= maxBelowSecondThreshold;
  return Math.max(
    rules.scaleMin,
    rules.componentMinGrade ?? rules.scaleMin,
    quotaFull ? secondThreshold : rules.scaleMin,
  );
}

function toGradedComponents(
  components: RiskComponentInput[],
  weightBase: number,
  rules: ApprovalRules,
): GradedComponent[] {
  const graded: GradedComponent[] = [];
  for (const component of components) {
    const { grade } = component;
    if (grade === null || !Number.isFinite(grade)) continue;
    graded.push({
      label: component.label,
      share: component.weightPct / weightBase,
      grade: clamp(grade, rules.scaleMin, rules.scaleMax),
    });
  }
  return graded;
}

/** null = no data for a verdict (no weight assessed) or invalid scale. */
function buildContext(input: CourseRiskInput): CourseContext | null {
  const { rules } = input;
  const span = rules.scaleMax - rules.scaleMin;
  const weighted = input.components.filter(
    (c) => Number.isFinite(c.weightPct) && c.weightPct > 0,
  );
  // Absolute weights: what is missing to 100% is still to be assessed (the user
  // may have entered only part of the components). Above 100 it is divided by the
  // sum, so that it never exceeds 100%.
  const weightBase = Math.max(PERCENT, sum(weighted.map((c) => c.weightPct)));
  if (!(span > 0)) return null;

  const graded = toGradedComponents(weighted, weightBase, rules);
  const gradedShare = sum(graded.map((g) => g.share));
  if (gradedShare <= FLOAT_EPSILON) return null;

  const earned = sum(graded.map((g) => g.grade * g.share));
  const projected = earned / gradedShare;
  const remainingShare = Math.max(0, 1 - gradedShare);
  const settled = remainingShare <= SETTLED_SHARE_TOLERANCE + FLOAT_EPSILON;
  const passRaw = LOWEST_PASSING_RAW[rules.rounding](rules.passMark);
  const rawNeeded = settled ? 0 : (passRaw - earned) / remainingShare;

  return {
    rules,
    span,
    passRaw,
    gradedShare: settled ? 1 : gradedShare,
    settled,
    projected,
    needed: settled
      ? 0
      : Math.max(rawNeeded, remainingComponentFloor(graded, rules)),
    finalPasses:
      applyRounding(projected, rules) >= rules.passMark - FLOAT_EPSILON,
    violations: HARD_RULE_CHECKS.flatMap((check) => check(graded, rules)),
    graded,
    remainingShares: remainingSharesOf(weighted, weightBase, remainingShare),
  };
}

/** State of continuous assessment; the first rule that applies wins. */
const OUTCOME_RULES: readonly {
  outcome: ContinuousOutcome;
  applies: (ctx: CourseContext) => boolean;
}[] = [
  { outcome: 'failed', applies: (ctx) => ctx.violations.length > 0 },
  { outcome: 'passed', applies: (ctx) => ctx.settled && ctx.finalPasses },
  { outcome: 'failed', applies: (ctx) => ctx.settled },
  {
    outcome: 'impossible',
    applies: (ctx) => ctx.needed > ctx.rules.scaleMax + FLOAT_EPSILON,
  },
];
const DEFAULT_OUTCOME: ContinuousOutcome = 'open';

function resolveOutcome(ctx: CourseContext): ContinuousOutcome {
  const match = OUTCOME_RULES.find((rule) => rule.applies(ctx));
  return match ? match.outcome : DEFAULT_OUTCOME;
}

function countSittings(rules: ApprovalRules): number {
  return FALLBACK_TRACKS.filter((t) => t.exists(rules)).length;
}

function fallbackTrack(rules: ApprovalRules): ApprovalTrack {
  const match = FALLBACK_TRACKS.find((t) => t.exists(rules));
  return match ? match.track : NO_FALLBACK_TRACK;
}

function isBelowPass(ctx: CourseContext): boolean {
  return ctx.projected < ctx.passRaw - FLOAT_EPSILON;
}

/** Shortfall of the shown average against the pass mark (0-1), weighted by what is assessed. */
function weightedShortfall(ctx: CourseContext): number {
  const belowPass = ctx.passRaw - ctx.rules.scaleMin;
  const ratio = belowPass > 0 ? (ctx.passRaw - ctx.projected) / belowPass : 0;
  return clamp(ratio, 0, 1) * ctx.gradedShare;
}

/** Points if continuous assessment failed now and only the single test were left. */
function fallbackPoints(ctx: CourseContext): number {
  const profile = FALLBACK_BY_SITTINGS[countSittings(ctx.rules)];
  return profile.base + weightedShortfall(ctx) * profile.shortfallMaxPoints;
}

/**
 * Needed on the rest as a fraction of the scale. Settled below the pass mark has
 * no rest left to save it: counts as impossible.
 */
function neededScaleRatio(ctx: CourseContext): number {
  if (ctx.settled) return ctx.finalPasses ? 0 : Number.POSITIVE_INFINITY;
  return (ctx.needed - ctx.rules.scaleMin) / ctx.span;
}

/** Shown average clearly below the pass mark (not just by decimals). */
function isFarBelowPass(ctx: CourseContext): boolean {
  const gap = (ctx.passRaw - ctx.projected) / ctx.span;
  return gap >= SEVERE_MIN_AVERAGE_GAP_RATIO - FLOAT_EPSILON;
}

/**
 * Severity from grades: 0 if the needed grade is still realistic; otherwise
 * "extreme" points that no single test limits (see SEVERE_NEED_CURVE).
 */
function severeGradePoints(ctx: CourseContext): number {
  const ratio = neededScaleRatio(ctx);
  if (ratio < SEVERE_NEED_SCALE_RATIO - FLOAT_EPSILON) return SCORE_MIN;
  if (!isFarBelowPass(ctx)) return SCORE_MIN;
  return Math.min(
    SEVERE_MAX_POINTS,
    interpolate(SEVERE_NEED_CURVE, ratio) +
      weightedShortfall(ctx) * SEVERE_SHORTFALL_MAX_POINTS,
  );
}

/** Difficulty d of the needed average (see NEED_DIFFICULTY_CURVE). */
function needDifficulty(ctx: CourseContext): number {
  const { scaleMin, scaleMax } = ctx.rules;
  if (ctx.needed <= ctx.passRaw) {
    const belowPass = ctx.passRaw - scaleMin;
    return belowPass > 0
      ? (ctx.needed - scaleMin) / belowPass
      : DIFFICULTY_AT_PASS;
  }
  const abovePass = scaleMax - ctx.passRaw;
  return abovePass > 0
    ? DIFFICULTY_AT_PASS + (ctx.needed - ctx.passRaw) / abovePass
    : DIFFICULTY_AT_MAX;
}

function performanceGapPoints(ctx: CourseContext): number {
  if (!isBelowPass(ctx)) return 0;
  const gap =
    (ctx.needed - ctx.projected) / (ctx.span * PERFORMANCE_GAP_FULL_SPAN_RATIO);
  return clamp(gap, 0, 1) * ctx.gradedShare * PERFORMANCE_GAP_MAX_POINTS;
}

function remainingReason(
  code: RiskReasonCode,
  ctx: CourseContext,
  impact: number,
): ScoredReason {
  return {
    code,
    params: {
      needed: display(ctx.needed),
      remaining: display((1 - ctx.gradedShare) * PERCENT),
    },
    impact,
  };
}

function lowAverageReason(ctx: CourseContext, impact: number): ScoredReason {
  return {
    code: 'LOW_AVERAGE_SO_FAR',
    params: {
      // Only used below the pass mark: round down, never "10 below 10".
      average: displayFloor(ctx.projected),
      passMark: display(ctx.rules.passMark),
    },
    impact,
  };
}

function pickReasons(
  entries: { when: boolean; build: () => ScoredReason }[],
): ScoredReason[] {
  return entries.filter((e) => e.when).map((e) => e.build());
}

function scoreOpenTrack(ctx: CourseContext): CoreScore {
  const needPoints = interpolate(NEED_DIFFICULTY_CURVE, needDifficulty(ctx));
  const gapPoints = performanceGapPoints(ctx);
  const continuousPoints = Math.min(
    OPEN_TRACK_MAX_POINTS,
    needPoints + gapPoints,
  );
  return {
    // With an exam/resit still ahead, the risk never exceeds that of going to the
    // test now, except for severity from grades (needed grade beyond what is realistic).
    points: Math.max(
      Math.min(continuousPoints, fallbackPoints(ctx)),
      severeGradePoints(ctx),
    ),
    reasons: pickReasons([
      {
        // Rounded like the score, so that a "medium" always has a reason.
        when: Math.round(needPoints) >= NEED_REASON_MIN_POINTS,
        build: () => remainingReason('HIGH_NEED_ON_REMAINING', ctx, needPoints),
      },
      {
        when: isBelowPass(ctx),
        build: () => lowAverageReason(ctx, gapPoints),
      },
    ]),
  };
}

/** Continuous assessment decided: the risk is that of the remaining single 100% test (or failure). */
function scoreFallbackTrack(
  ctx: CourseContext,
  causes: RiskReason[],
): CoreScore {
  const sittings = countSittings(ctx.rules);
  const profile = FALLBACK_BY_SITTINGS[sittings];
  const shortfallPoints = weightedShortfall(ctx) * profile.shortfallMaxPoints;
  const lowAverageIsCause = causes.some((r) => r.code === 'LOW_AVERAGE_SO_FAR');
  return {
    points: Math.max(profile.base + shortfallPoints, severeGradePoints(ctx)),
    reasons: [
      ...causes.map((r) => ({ ...r, impact: profile.base })),
      ...pickReasons([
        {
          when: sittings > 0,
          build: () => ({
            code: 'ONLY_EXAM_TRACK_LEFT',
            params: { track: fallbackTrack(ctx.rules) },
            impact: profile.base,
          }),
        },
        {
          when: !lowAverageIsCause && isBelowPass(ctx),
          build: () => lowAverageReason(ctx, shortfallPoints),
        },
      ]),
    ],
  };
}

/** Without a violated hard rule, the settled final grade below the pass mark is the cause. */
function failureCauses(ctx: CourseContext): RiskReason[] {
  return ctx.violations.length > 0
    ? ctx.violations
    : [lowAverageReason(ctx, SCORE_MIN)];
}

const CORE_SCORERS: Record<
  ContinuousOutcome,
  (ctx: CourseContext) => CoreScore
> = {
  open: scoreOpenTrack,
  passed: () => ({ points: SCORE_MIN, reasons: [] }),
  failed: (ctx) => scoreFallbackTrack(ctx, failureCauses(ctx)),
  impossible: (ctx) =>
    scoreFallbackTrack(ctx, [
      remainingReason('IMPOSSIBLE_ON_REMAINING', ctx, SCORE_MIN),
    ]),
};

const TRACK_BY_OUTCOME: Record<
  ContinuousOutcome,
  (rules: ApprovalRules) => ApprovalTrack
> = {
  open: () => 'CONTINUOUS',
  passed: () => 'CONTINUOUS',
  failed: fallbackTrack,
  impossible: fallbackTrack,
};

/** neededOnRemaining only makes sense with continuous assessment still in play or impossible. */
const NEEDED_VISIBLE: Record<ContinuousOutcome, boolean> = {
  open: true,
  impossible: true,
  passed: false,
  failed: false,
};

const keepEverySignal = (): boolean => true;

const SIGNAL_FILTER_BY_OUTCOME: Record<
  ContinuousOutcome,
  (code: RiskReasonCode) => boolean
> = {
  open: keepEverySignal,
  failed: keepEverySignal,
  impossible: keepEverySignal,
  passed: (code) => SIGNALS_RELEVANT_WHEN_PASSED.has(code),
};

function lowStudySignal(input: CourseRiskInput): ScoredReason | null {
  const { studiedMinutes, estimatedMinutes } = input;
  if (studiedMinutes === null || estimatedMinutes === null) return null;
  if (!(estimatedMinutes > 0)) return null;
  const ratio = Math.max(0, studiedMinutes) / estimatedMinutes;
  if (!(ratio < LOW_STUDY_RATIO)) return null;
  return {
    code: 'LOW_STUDY_TIME',
    params: {
      studied: Math.round(studiedMinutes),
      estimated: Math.round(estimatedMinutes),
    },
    impact: (1 - ratio / LOW_STUDY_RATIO) * LOW_STUDY_MAX_POINTS,
  };
}

function absenceSignal(input: CourseRiskInput): ScoredReason | null {
  const { absenceSharePct, absenceLimitPct } = input;
  if (absenceSharePct === null || absenceLimitPct === null) return null;
  if (!(absenceLimitPct > 0)) return null;
  const usage = absenceSharePct / absenceLimitPct;
  const band = ABSENCE_BANDS.find((b) => usage >= b.minUsage - FLOAT_EPSILON);
  if (!band) return null;
  return {
    code: band.code,
    params: {
      share: display(absenceSharePct),
      limit: display(absenceLimitPct),
    },
    impact: band.points,
  };
}

function postponedSignal(input: CourseRiskInput): ScoredReason | null {
  if (!(input.postponedCount >= POSTPONED_MIN_COUNT)) return null;
  return {
    code: 'POSTPONED_TASKS',
    params: { count: input.postponedCount },
    impact:
      Math.min(input.postponedCount, POSTPONED_CAP_COUNT) *
      POSTPONED_POINTS_PER_TASK,
  };
}

const SECONDARY_SIGNALS: readonly ((
  input: CourseRiskInput,
) => ScoredReason | null)[] = [lowStudySignal, absenceSignal, postponedSignal];

/** 0-1 fraction of the scale converted to the course grade. */
function toCourseScale(fraction: number, rules: ApprovalRules): number {
  return display(fraction * (rules.scaleMax - rules.scaleMin) + rules.scaleMin);
}

/**
 * History with the teacher (0-1 normalized averages). It only counts with a
 * sufficient sample and a clear margin; the weight scales with the risk that
 * already exists through other paths, so alone it never changes anything.
 */
function teacherSignal(
  input: CourseRiskInput,
  scoreSoFar: number,
): ScoredReason | null {
  const { teacher, rules } = input;
  if (teacher === null || !(teacher.sampleWithTeacher >= TEACHER_MIN_SAMPLE)) {
    return null;
  }
  const gap = teacher.avgOthers - teacher.avgWithTeacher;
  if (!(gap >= TEACHER_MIN_GAP_RATIO - FLOAT_EPSILON)) return null;
  const strength = clamp(gap / TEACHER_FULL_GAP_RATIO, 0, 1);
  const leverage = clamp(scoreSoFar / TEACHER_FULL_EFFECT_SCORE, 0, 1);
  return {
    code: 'TEACHER_HISTORY_LOWER',
    params: {
      teacher: teacher.name,
      withTeacher: toCourseScale(teacher.avgWithTeacher, rules),
      others: toCourseScale(teacher.avgOthers, rules),
    },
    impact: strength * leverage * TEACHER_MAX_POINTS,
  };
}

/**
 * Model chance of failing (0-100), with the ceiling of the weight to assess.
 * Final grade already passing: 0.
 */
/**
 * Without hard rules and with all the remaining weight at the minimum grade of
 * the scale the final grade still passes: there is no residual risk.
 */
function remainingCannotFail(ctx: CourseContext): boolean {
  const { rules } = ctx;
  // Custom rules also count: future components can violate them.
  const hasHardRules =
    rules.componentMinGrade !== null ||
    (rules.secondThreshold !== null &&
      rules.maxBelowSecondThreshold !== null) ||
    (rules.customRules ?? []).length > 0;
  if (hasHardRules || ctx.remainingShares.length === 0) return false;
  const earned = sum(ctx.graded.map((g) => g.grade * g.share));
  const worst = earned + rules.scaleMin * sum(ctx.remainingShares);
  return applyRounding(worst, rules) >= rules.passMark - FLOAT_EPSILON;
}

function modelFailChancePct(
  ctx: CourseContext,
  outcome: ContinuousOutcome,
): number {
  if (outcome === 'passed') return SCORE_MIN;
  if (outcome === 'open' && remainingCannotFail(ctx)) return SCORE_MIN;
  const passPct = modelPassPct({
    rules: ctx.rules,
    passRaw: ctx.passRaw,
    graded: ctx.graded,
    remainingShares: ctx.remainingShares,
    continuousOpen: outcome === 'open',
    sittings: countSittings(ctx.rules),
    round: (value) => applyRounding(value, ctx.rules),
  });
  const remainingPct = (1 - ctx.gradedShare) * PERCENT;
  // Rounds the chance of failing up: the chance of passing never exceeds the ceiling.
  return Math.ceil(
    PERCENT - Math.min(passPct, passCeilingPct(remainingPct)) - FLOAT_EPSILON,
  );
}

/** Residual risk: with weight to assess and continuous assessment still open it is never zero. */
function residualReason(
  ctx: CourseContext,
  outcome: ContinuousOutcome,
): ScoredReason[] {
  if (outcome !== 'open' || ctx.remainingShares.length === 0) return [];
  if (remainingCannotFail(ctx)) return [];
  const { rules } = ctx;
  const { componentMinGrade, secondThreshold, maxBelowSecondThreshold } = rules;
  const params = {
    remaining: display((1 - ctx.gradedShare) * PERCENT),
    count: ctx.remainingShares.length,
  };
  const hasQuota = secondThreshold !== null && maxBelowSecondThreshold !== null;
  if (componentMinGrade !== null && hasQuota) {
    return [
      {
        code: 'REMAINING_UNCERTAINTY',
        params: {
          ...params,
          min: display(componentMinGrade),
          second: display(secondThreshold),
          max: maxBelowSecondThreshold,
        },
        impact: RESIDUAL_REASON_IMPACT,
      },
    ];
  }
  // Only the per-component minimum, or no hard rule: simpler texts.
  return [
    componentMinGrade !== null
      ? {
          code: 'REMAINING_UNCERTAINTY_MIN',
          params: { ...params, min: display(componentMinGrade) },
          impact: RESIDUAL_REASON_IMPACT,
        }
      : {
          code: 'REMAINING_UNCERTAINTY_BASIC',
          params,
          impact: RESIDUAL_REASON_IMPACT,
        },
  ];
}

/**
 * Risk of failing a course. null when no weight is assessed (the other signals
 * alone are not enough for a verdict).
 */
export function computeCourseRisk(input: CourseRiskInput): CourseRisk | null {
  const ctx = buildContext(input);
  if (ctx === null) return null;

  const outcome = resolveOutcome(ctx);
  const core = CORE_SCORERS[outcome](ctx);
  const keepSignal = SIGNAL_FILTER_BY_OUTCOME[outcome];

  const secondary = SECONDARY_SIGNALS.map((evaluate) => evaluate(input))
    .filter(isPresent)
    .filter((r) => keepSignal(r.code));
  const modelFailPct = modelFailChancePct(ctx, outcome);
  const secondaryPoints = Math.min(
    SECONDARY_MAX_POINTS,
    sum(secondary.map((r) => r.impact)),
  );
  // The model is the floor of the core; the secondary signals add on top.
  const scoreSoFar = Math.max(core.points, modelFailPct) + secondaryPoints;
  // The teacher weighs by the risk from the grades, not by the residual risk of the model.
  const teacherLeverageScore = core.points + secondaryPoints;
  const teacher = [teacherSignal(input, teacherLeverageScore)]
    .filter(isPresent)
    .filter((r) => keepSignal(r.code));

  const residual = residualReason(ctx, outcome);
  const score = Math.round(
    clamp(scoreSoFar + sum(teacher.map((r) => r.impact)), SCORE_MIN, SCORE_MAX),
  );
  const reasons = [...core.reasons, ...secondary, ...teacher, ...residual]
    .sort((a, b) => b.impact - a.impact)
    .map(({ code, params }) => ({ code, params }));
  const gradedWeightPct = display(ctx.gradedShare * PERCENT);

  return {
    areaId: input.areaId,
    areaName: input.areaName,
    colorHex: input.colorHex,
    score,
    level: levelFor(score),
    track: TRACK_BY_OUTCOME[outcome](input.rules),
    reasons,
    currentAverage: display(ctx.projected),
    gradedWeightPct,
    remainingWeightPct: display(PERCENT - gradedWeightPct),
    neededOnRemaining: NEEDED_VISIBLE[outcome] ? display(ctx.needed) : null,
  };
}
