import type { ApprovalRules } from './approval-rules.types';
import { evaluateCustomRules } from './custom-rules';

// Probability of passing with weight still to be assessed (N47, pessimistic).
// Pure: no Nest or Prisma, and deterministic (PRNG with a fixed seed, the
// same random numbers on every call, so the same input always gives the same
// result and small grade changes move it in a predictable way).
//
// Model:
// - Each missing component draws a normal grade. The mean comes from the
//   mean of the grades already obtained (weighted by weight) pulled towards a
//   pessimistic prior (few grades are worth little; with 1 grade the prior weighs
//   more than it); the deviation is the prior's, so that the chance always goes up
//   when a grade goes up.
// - Each missing component also has a probability of being failed for
//   external reasons (illness, blocker, absence), proportional to its weight
//   (EXTERNAL_FAILURE_PROBABILITY applies to ASSUMED_COMPONENT_SHARE): it counts as
//   the minimum grade of the scale, which breaks the per-component minimum and
//   spends the quota of the secondary threshold.
// - The whole continuous assessment is simulated with the rules as data (minimum
//   per component, maximum below the secondary threshold, rounded final average).
// - If continuous assessment fails, the single test (exam, resit) only saves it
//   with the probability of a raw grade reaching the pass mark, discounted by the
//   difficulty of a 100% test and per attempt.
// - The result is also limited by a ceiling that drops with the weight still to assess.

/** Simulation samples (typical error below 1 percentage point). */
const SIMULATION_SAMPLES = 4000;
/** Fixed PRNG seed: reproducible results. */
const SIMULATION_SEED = 0x2f6e2b1;

/** Prior for the grade of a future component, as a fraction of the scale. */
const PRIOR_MEAN_SCALE_RATIO = 0.6;
const PRIOR_SD_SCALE_RATIO = 0.15;
/** How many "grades" the prior is worth (prior weight against the real grades). */
const PRIOR_STRENGTH = 2;

/** Chance of a future component of weight ASSUMED_COMPONENT_SHARE being failed for external reasons. */
export const EXTERNAL_FAILURE_PROBABILITY = 0.05;
/** Difficulty of a single 100% test compared with a normal component. */
export const SITTING_PASS_FACTOR = 0.65;

/** Unassessed weight not allocated to components: each one is assumed this size (0-1 fraction). */
export const ASSUMED_COMPONENT_SHARE = 0.25;

/**
 * Ceiling of the chance of passing (%) with weight still to assess:
 * 100 - (BASE + PER_PCT * weight still to assess in %).
 */
export const CEILING_BASE_RISK_PCT = 2;
export const CEILING_RISK_PER_REMAINING_PCT = 0.25;

const PERCENT = 100;
const FLOAT_EPSILON = 1e-9;
const ERF_A = [
  0.254829592, -0.284496736, 1.421413741, -1.453152027, 1.061405429,
];
const ERF_P = 0.3275911;
const SQRT_TWO = Math.SQRT2;
const TWO_PI = 2 * Math.PI;
const UINT32 = 4294967296;

export interface GradedShare {
  grade: number;
  /** Fraction (0-1) of the total weight of the course. */
  share: number;
  /** Component name; only custom rules with labelContains use it. */
  label?: string;
}

export interface PassModelInput {
  rules: ApprovalRules;
  /** Lowest raw grade that passes after rounding. */
  passRaw: number;
  graded: readonly GradedShare[];
  /** Fraction (0-1) of each missing component. Empty = final grade settled. */
  remainingShares: readonly number[];
  /** false = continuous assessment is already decided (only the single test counts). */
  continuousOpen: boolean;
  /** Provas unicas disponiveis (exame, recurso). */
  sittings: number;
  /** Rounds a final grade (see applyRounding in the engine). */
  round: (value: number) => number;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / UINT32;
  };
}

function normalCdf(z: number): number {
  const x = Math.abs(z) / SQRT_TWO;
  const t = 1 / (1 + ERF_P * x);
  const poly =
    ((((ERF_A[4] * t + ERF_A[3]) * t + ERF_A[2]) * t + ERF_A[1]) * t +
      ERF_A[0]) *
    t;
  const erf = 1 - poly * Math.exp(-x * x);
  return z >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf);
}

/**
 * Normal grade of a future component. The mean is that of the obtained grades
 * (weighted by weight), shrunk towards the pessimistic prior. The deviation is
 * the prior's and does not come from the spread of the grades: with few grades
 * that spread is unreliable and could make a higher grade lower the chance of
 * passing.
 */
export function futureGradeModel(
  graded: readonly GradedShare[],
  rules: ApprovalRules,
): { mean: number; sd: number } {
  const span = rules.scaleMax - rules.scaleMin;
  const priorMean = rules.scaleMin + PRIOR_MEAN_SCALE_RATIO * span;
  const k = graded.length;
  const totalShare = graded.reduce((acc, g) => acc + g.share, 0);
  const observedMean =
    k > 0 && totalShare > 0
      ? graded.reduce((acc, g) => acc + g.grade * g.share, 0) / totalShare
      : priorMean;
  const mean =
    (k * observedMean + PRIOR_STRENGTH * priorMean) / (k + PRIOR_STRENGTH);
  return { mean, sd: PRIOR_SD_SCALE_RATIO * span };
}

function countBelow(grades: readonly number[], threshold: number): number {
  return grades.filter((g) => g < threshold - FLOAT_EPSILON).length;
}

function violatesHardRules(
  grades: readonly number[],
  rules: ApprovalRules,
): boolean {
  const { componentMinGrade, secondThreshold, maxBelowSecondThreshold } = rules;
  if (
    componentMinGrade !== null &&
    grades.some((g) => g < componentMinGrade - FLOAT_EPSILON)
  ) {
    return true;
  }
  return (
    secondThreshold !== null &&
    maxBelowSecondThreshold !== null &&
    countBelow(grades, secondThreshold) > maxBelowSecondThreshold
  );
}

/** Chance of a future component being failed: grows with its weight. */
export function missProbability(share: number): number {
  return (
    1 - (1 - EXTERNAL_FAILURE_PROBABILITY) ** (share / ASSUMED_COMPONENT_SHARE)
  );
}

/** Probability (0-1) of continuous assessment passing, with uncertain future components. */
function continuousPassProbability(input: PassModelInput): number {
  const { rules, graded, remainingShares } = input;
  const gradedGrades = graded.map((g) => g.grade);
  // Hard rules already violated by the obtained grades: continuous assessment fails.
  if (violatesHardRules(gradedGrades, rules)) return 0;
  // Custom rules: only over the grades already obtained (they are not simulated in
  // future components, see custom-rules.ts). Without a label it counts as ''.
  const customViolations = evaluateCustomRules(
    graded.map((g) => ({
      label: g.label ?? '',
      grade: g.grade,
      share: g.share,
    })),
    rules,
  );
  if (customViolations.length > 0) return 0;
  const earned = graded.reduce((acc, g) => acc + g.grade * g.share, 0);
  const { mean, sd } = futureGradeModel(graded, rules);
  const { componentMinGrade, secondThreshold, maxBelowSecondThreshold } = rules;
  const gradedBelowSecond =
    secondThreshold === null ? 0 : countBelow(gradedGrades, secondThreshold);
  const missProbabilities = remainingShares.map(missProbability);
  const random = mulberry32(SIMULATION_SEED);
  const gauss = (): number =>
    Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(TWO_PI * random());

  let passes = 0;
  for (let i = 0; i < SIMULATION_SAMPLES; i += 1) {
    let final = earned;
    let belowMin = false;
    let belowSecond = gradedBelowSecond;
    remainingShares.forEach((share, index) => {
      const missed = random() < missProbabilities[index];
      const drawn = mean + sd * gauss();
      const grade = missed
        ? rules.scaleMin
        : Math.min(rules.scaleMax, Math.max(rules.scaleMin, drawn));
      final += grade * share;
      if (
        componentMinGrade !== null &&
        grade < componentMinGrade - FLOAT_EPSILON
      ) {
        belowMin = true;
      }
      if (secondThreshold !== null && grade < secondThreshold - FLOAT_EPSILON) {
        belowSecond += 1;
      }
    });
    const quotaBroken =
      maxBelowSecondThreshold !== null && belowSecond > maxBelowSecondThreshold;
    const passesMark = input.round(final) >= rules.passMark - FLOAT_EPSILON;
    if (passesMark && !belowMin && !quotaBroken) passes += 1;
  }
  return passes / SIMULATION_SAMPLES;
}

/** Probability (0-1) of passing through the single tests only (exam, resit). */
function sittingsPassProbability(input: PassModelInput): number {
  const { mean, sd } = futureGradeModel(input.graded, input.rules);
  const rawChance = 1 - normalCdf((input.passRaw - mean) / sd);
  const perSitting =
    (1 - EXTERNAL_FAILURE_PROBABILITY) * SITTING_PASS_FACTOR * rawChance;
  return 1 - (1 - perSitting) ** input.sittings;
}

/** Ceiling (%) of the chance of passing for a weight still to assess (%). 100 with none left. */
export function passCeilingPct(remainingWeightPct: number): number {
  if (!(remainingWeightPct > 0)) return PERCENT;
  return (
    PERCENT -
    (CEILING_BASE_RISK_PCT +
      CEILING_RISK_PER_REMAINING_PCT * remainingWeightPct)
  );
}

/**
 * Chance of passing in % (continuous + single test), WITHOUT the ceiling.
 * Without future components continuous assessment is deterministic (the hard
 * rule or the average already decided).
 */
export function modelPassPct(input: PassModelInput): number {
  if (!(input.rules.scaleMax > input.rules.scaleMin)) return 0;
  const continuous = input.continuousOpen
    ? continuousPassProbability(input)
    : 0;
  const fallback = sittingsPassProbability(input);
  return PERCENT * (continuous + (1 - continuous) * fallback);
}
