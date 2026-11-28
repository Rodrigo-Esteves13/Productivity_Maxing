import type { CourseRisk } from '../approval-rules/approval-rules.types';
import {
  CONFIDENCE_HIGH_FROM_PCT,
  CONFIDENCE_MEDIUM_FROM_PCT,
} from './course-risk.constants';
import type { CourseRiskConfidence } from './course-risk-overview.types';

// Heuristic estimate (simulated, not a prediction) of the chance of passing from the
// engine risk score (0..100). The score already includes the pessimistic model of
// the ungraded weight (pass-probability.ts), with a cap that drops with that weight.
export const PASS_CHANCE_MIN_PCT = 0;
export const PASS_CHANCE_MAX_PCT = 100;
// While there is still ungraded weight, there is never certainty (of passing or failing).
export const PASS_CHANCE_UNCERTAIN_MIN = 1;
export const PASS_CHANCE_UNCERTAIN_MAX = 99;

/**
 * 100 - score, rounded to an integer. Limited to [0, 100] with no remaining
 * weight, and to [1, 99] while there is ungraded weight and the failure is not
 * decided (score 100).
 */
export function passChancePct(
  risk: Pick<CourseRisk, 'score' | 'remainingWeightPct'>,
): number {
  const raw = Math.round(PASS_CHANCE_MAX_PCT - risk.score);
  // Maximum score = failure decided: not even ungraded weight gives a minimum chance.
  const open = risk.remainingWeightPct > 0 && risk.score < PASS_CHANCE_MAX_PCT;
  const min = open ? PASS_CHANCE_UNCERTAIN_MIN : PASS_CHANCE_MIN_PCT;
  const max = open ? PASS_CHANCE_UNCERTAIN_MAX : PASS_CHANCE_MAX_PCT;
  return Math.min(max, Math.max(min, raw));
}

/** Complement of the chance of passing. */
export function failChancePct(passChance: number): number {
  return PASS_CHANCE_MAX_PCT - passChance;
}

/** Confidence by evidence: already graded weight (low < medium < high). */
export function confidenceFor(gradedWeightPct: number): CourseRiskConfidence {
  if (gradedWeightPct >= CONFIDENCE_HIGH_FROM_PCT) return 'high';
  if (gradedWeightPct >= CONFIDENCE_MEDIUM_FROM_PCT) return 'medium';
  return 'low';
}
