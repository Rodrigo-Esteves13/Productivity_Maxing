import type { CourseRisk, CourseRiskOverviewRow, CourseRiskSummary, RiskLevel } from '../types/models';
import { formatNumber, formatPercent } from './ratings';

/** Translation function as the risk components receive it. */
export type RiskTranslate = (key: string, params?: Record<string, string | number>) => string;

/** Maximum courses listed on the dashboard card (the /risk page shows all). */
export const DASHBOARD_RISK_ROWS_MAX = 5;

// Decimal places of the already assessed weight shown in the tips.
const GRADED_WEIGHT_FRACTION_DIGITS = 1;
const GRADED_WEIGHT_SCALE = 10 ** GRADED_WEIGHT_FRACTION_DIGITS;
// Margin for the floating point error when truncating (4.35 * 10 = 43.49999...).
const FLOOR_EPSILON = 1e-9;

// Maximum decimal places of numbers shown in the reasons (the engine already rounds).
const REASON_MAX_FRACTION_DIGITS = 2;

/**
 * Formats the numeric params of a reason with the decimal separator of the active
 * language (pt 17,7 / en 17.7). Texts (label, teacher) stay as they are.
 */
export function formatReasonParams(
  params: Record<string, string | number>,
  lang: string,
): Record<string, string | number> {
  const formatter = new Intl.NumberFormat(lang, { maximumFractionDigits: REASON_MAX_FRACTION_DIGITS });
  return Object.fromEntries(
    Object.entries(params).map(([key, value]) => [key, typeof value === 'number' ? formatter.format(value) : value]),
  );
}

// Badge and bar color per level (table instead of if/else).
// No green: the low level stays neutral.
export const RISK_LEVEL_STYLE: Record<RiskLevel, { badge: string; fill: string }> = {
  low: { badge: 'border-neutral-700 bg-neutral-800/60 text-neutral-300', fill: 'bg-neutral-500' },
  medium: { badge: 'border-violet-700 bg-violet-900/30 text-violet-200', fill: 'bg-violet-500' },
  high: { badge: 'border-red-800 bg-red-900/20 text-red-300', fill: 'bg-red-500/80' },
  extreme: { badge: 'border-red-700 bg-red-900/30 text-red-200', fill: 'bg-red-600' },
};

/** Row with a verdict: risk and probabilities are always filled in. */
export type AssessedRiskRow = CourseRiskOverviewRow & {
  risk: CourseRisk;
  passChancePct: number;
  failChancePct: number;
};

export function isAssessedRow(row: CourseRiskOverviewRow): row is AssessedRiskRow {
  return row.status === 'assessed' && row.risk !== null && row.passChancePct !== null && row.failChancePct !== null;
}

/** Separates the rows keeping the backend order (assessed first). */
export function splitOverviewRows(rows: CourseRiskOverviewRow[]): {
  assessed: AssessedRiskRow[];
  notEnoughData: CourseRiskOverviewRow[];
} {
  const assessed: AssessedRiskRow[] = [];
  const notEnoughData: CourseRiskOverviewRow[] = [];
  for (const row of rows) {
    if (isAssessedRow(row)) assessed.push(row);
    else notEnoughData.push(row);
  }
  return { assessed, notEnoughData };
}

/** Danger toned card when some course is at high or extreme level. */
export function hasSeriousRisk(summary: CourseRiskSummary): boolean {
  return summary.highRiskCourses > 0;
}

const PERCENT_BASE = 100;

/** Integer percentage in the language format (72 -> "72%" / "72 %"). */
export function formatChancePct(value: number, lang: string): string {
  return formatPercent(value / PERCENT_BASE, lang);
}

/**
 * Already assessed weight (0 to 100) truncated to one decimal, never rounded
 * up: 9.6 stays "9.6" and never "10" next to "needs at least 10".
 */
export function formatGradedWeight(value: number, lang: string): string {
  const floored = Math.floor(value * GRADED_WEIGHT_SCALE + FLOOR_EPSILON) / GRADED_WEIGHT_SCALE;
  return formatNumber(floored, lang, GRADED_WEIGHT_FRACTION_DIGITS);
}

/** Confidence that deserves a label: high needs no notice. */
export type NoticeableConfidence = 'low' | 'medium';

export function confidenceNotice(row: CourseRiskOverviewRow): NoticeableConfidence | null {
  return row.confidence === 'low' || row.confidence === 'medium' ? row.confidence : null;
}

/** Some assessed course is an early estimate (few grades entered). */
export function hasLowConfidenceRow(rows: CourseRiskOverviewRow[]): boolean {
  return rows.some((row) => isAssessedRow(row) && row.confidence === 'low');
}

export type NeededSituation = 'value' | 'closed' | 'otherTrack';

/**
 * What to show in "needed on the rest" when the engine gives no value:
 * no weight left to assess (closed) or the continuous path is no longer enough
 * and the exam/resit counts.
 */
export function neededSituation(risk: CourseRisk): NeededSituation {
  if (risk.neededOnRemaining !== null) return 'value';
  return risk.track === 'CONTINUOUS' ? 'closed' : 'otherTrack';
}
