import { roundTo } from '../common/round.util';
import type {
  ApprovalRules,
  CustomRule,
  CustomRuleKind,
} from './approval-rules.types';
import {
  CUSTOM_RULE_KINDS,
  CUSTOM_RULE_LABEL_MAX,
  CUSTOM_RULE_MAX_BELOW_LIMIT,
  CUSTOM_RULES_MAX,
} from './custom-rules.constants';

// Custom passing rules (added to the two fixed engine ones). Pure: no Nest
// nor Prisma, used by the risk engine, by the passing probability and by the
// service (sanitizeCustomRules reads the Json column).
//
// Only ALREADY assessed components are evaluated (conservative): what future
// components would do to these rules is not simulated. A rule violated by the grades
// already obtained decides continuous assessment (like the fixed rules).
//
// MAX_BELOW: at most `maxBelow` assessed components (filtered by
//   labelContains) with grade < threshold.
// GROUP_AVG_MIN: average weighted by weight (share) of the filtered assessed
//   components has to be >= threshold. Only counts with at least one component
//   that matches the filter.

/** Floating point tolerance, same as the engine. */
const FLOAT_EPSILON = 1e-9;
/** Decimal places of the threshold (the DTO accepts 2). */
const THRESHOLD_DECIMALS = 2;

export interface CustomRuleComponent {
  label: string;
  grade: number;
  /** Fraction (0-1) of the total course weight. */
  share: number;
}

export type CustomRuleViolation = {
  rule: CustomRule;
  /** MAX_BELOW: components below the threshold. GROUP_AVG_MIN: components in the group. */
  count: number;
  /** GROUP_AVG_MIN: weighted average of the group. MAX_BELOW: null. */
  average: number | null;
};

/** No accents, lowercase, collapsed spaces: for comparing names. */
export function normalizeLabel(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function matchesLabel(label: string, labelContains: string | null): boolean {
  if (labelContains === null) return true;
  const needle = normalizeLabel(labelContains);
  if (needle === '') return true;
  return normalizeLabel(label).includes(needle);
}

const isBelow = (grade: number, threshold: number): boolean =>
  grade < threshold - FLOAT_EPSILON;

/**
 * The DTO already enforces [scaleMin, scaleMax]; if the scale changed afterwards, a rule
 * outside it is ignored instead of failing (or passing) everything meaninglessly.
 */
const thresholdInScale = (threshold: number, rules: ApprovalRules): boolean =>
  Number.isFinite(threshold) &&
  threshold >= rules.scaleMin - FLOAT_EPSILON &&
  threshold <= rules.scaleMax + FLOAT_EPSILON;

type RuleEvaluator = (
  rule: CustomRule,
  matching: readonly CustomRuleComponent[],
) => CustomRuleViolation | null;

const EVALUATORS: Record<CustomRuleKind, RuleEvaluator> = {
  MAX_BELOW: (rule, matching) => {
    if (rule.maxBelow === null) return null;
    const count = matching.filter((c) =>
      isBelow(c.grade, rule.threshold),
    ).length;
    return count > rule.maxBelow ? { rule, count, average: null } : null;
  },
  GROUP_AVG_MIN: (rule, matching) => {
    if (matching.length === 0) return null;
    const totalShare = matching.reduce((acc, c) => acc + c.share, 0);
    // With no weight at all (odd data) falls back to the simple average.
    const average =
      totalShare > FLOAT_EPSILON
        ? matching.reduce((acc, c) => acc + c.grade * c.share, 0) / totalShare
        : matching.reduce((acc, c) => acc + c.grade, 0) / matching.length;
    return isBelow(average, rule.threshold)
      ? { rule, count: matching.length, average }
      : null;
  },
};

/** Custom rules violated by the already assessed components. [] without rules. */
export function evaluateCustomRules(
  components: readonly CustomRuleComponent[],
  rules: ApprovalRules,
): CustomRuleViolation[] {
  const customRules = rules.customRules ?? [];
  if (customRules.length === 0) return [];
  const graded = components.filter(
    (c) => Number.isFinite(c.grade) && Number.isFinite(c.share),
  );
  const violations: CustomRuleViolation[] = [];
  for (const rule of customRules) {
    const evaluate = EVALUATORS[rule.kind];
    if (!evaluate || !thresholdInScale(rule.threshold, rules)) continue;
    const matching = graded.filter((c) =>
      matchesLabel(c.label, rule.labelContains),
    );
    const violation = evaluate(rule, matching);
    if (violation) violations.push(violation);
  }
  return violations;
}

const formatNumber = (value: number): string =>
  String(roundTo(value, THRESHOLD_DECIMALS));

const DESCRIBERS: Record<CustomRuleKind, (rule: CustomRule) => string> = {
  MAX_BELOW: (rule) =>
    `max ${rule.maxBelow ?? 0} < ${formatNumber(rule.threshold)}`,
  GROUP_AVG_MIN: (rule) => `avg >= ${formatNumber(rule.threshold)}`,
};

/**
 * Short, neutral text of the rule for the reason params (the UI translates the sentence
 * around it). E.g.: `max 1 < 8 "teste"`, `avg >= 9.5`.
 */
export function describeCustomRule(rule: CustomRule): string {
  const describe = DESCRIBERS[rule.kind];
  const base = describe ? describe(rule) : rule.kind;
  return rule.labelContains ? `${base} "${rule.labelContains}"` : base;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isKind = (value: unknown): value is CustomRuleKind =>
  typeof value === 'string' &&
  (CUSTOM_RULE_KINDS as readonly string[]).includes(value);

function sanitizeLabel(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().slice(0, CUSTOM_RULE_LABEL_MAX).trim();
  return trimmed === '' ? null : trimmed;
}

function sanitizeMaxBelow(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isInteger(value)) return undefined;
  if (value < 0 || value > CUSTOM_RULE_MAX_BELOW_LIMIT) return undefined;
  return value;
}

/** undefined = item invalido (descarta-se). */
function sanitizeRule(value: unknown): CustomRule | undefined {
  if (!isRecord(value)) return undefined;
  const { kind, threshold } = value;
  if (!isKind(kind)) return undefined;
  if (typeof threshold !== 'number' || !Number.isFinite(threshold)) {
    return undefined;
  }
  const labelContains = sanitizeLabel(value.labelContains);
  if (kind === 'GROUP_AVG_MIN') {
    return { kind, threshold, maxBelow: null, labelContains };
  }
  const maxBelow = sanitizeMaxBelow(value.maxBelow);
  if (maxBelow === undefined) return undefined;
  return { kind, threshold, maxBelow, labelContains };
}

/**
 * Reads the Json column of the custom rules with suspicion: anything that
 * is not an array yields []; malformed items are discarded; at most
 * CUSTOM_RULES_MAX rules.
 */
export function sanitizeCustomRules(value: unknown): CustomRule[] {
  if (!Array.isArray(value)) return [];
  const rules: CustomRule[] = [];
  for (const item of value as unknown[]) {
    if (rules.length >= CUSTOM_RULES_MAX) break;
    const rule = sanitizeRule(item);
    if (rule) rules.push(rule);
  }
  return rules;
}
