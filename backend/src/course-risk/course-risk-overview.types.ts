// Shared contract of the risk summary (N49). Fixed shapes: backend and
// frontend depend on them.
//
// Route (JWT, all filtered by userId, same throttle as GET /course-risk):
//   GET /course-risk/overview?absenceLimitPct=&periodId=  -> CourseRiskOverview
//   (literal: declare BEFORE any route with a parameter; today there is only GET /)
//
// Unlike GET /course-risk, the overview returns ALL courses with
// at least one task or component in scope (periodId, or all non-archived
// periods), even those without enough data. That way the widget and the page
// can always show a summary.

import type { CourseRisk } from '../approval-rules/approval-rules.types';

/** assessed = there is a verdict (risk filled in); not_enough_data = not enough assessed weight. */
export type CourseRiskOverviewStatus = 'assessed' | 'not_enough_data';

export type CourseRiskConfidence = 'low' | 'medium' | 'high';

export interface CourseRiskOverviewRow {
  areaId: string;
  areaName: string;
  colorHex: string;
  status: CourseRiskOverviewStatus;
  /** null when not_enough_data. */
  risk: CourseRisk | null;
  /**
   * Heuristic estimate, not a statistical prediction: 100 - risk.score
   * (the score includes the residual risk of the ungraded weight),
   * rounded to an integer in [0, 100]. null when not_enough_data.
   */
  passChancePct: number | null;
  /** 100 - passChancePct. null when not_enough_data. */
  failChancePct: number | null;
  /**
   * How much evidence supports the estimate, by the already graded weight: low <
   * CONFIDENCE_MEDIUM_FROM_PCT, medium < CONFIDENCE_HIGH_FROM_PCT, else high.
   * With remaining weight > 0 the chance is limited to [1, 99] (never certainty).
   * null when not_enough_data.
   */
  confidence: CourseRiskConfidence | null;
  /** Already graded weight in %, 0 if the engine returned nothing. */
  gradedWeightPct: number;
}

export interface CourseRiskSummary {
  totalCourses: number;
  assessedCourses: number;
  /** level high or extreme. */
  highRiskCourses: number;
  mediumRiskCourses: number;
  lowRiskCourses: number;
  /** Average of passChancePct of assessed courses weighted by gradedWeightPct, null if none. */
  avgPassChancePct: number | null;
  /** Assessed course with the lowest passChancePct (tie: highest score), null if none. */
  worst: { areaId: string; areaName: string; passChancePct: number } | null;
  /** MIN_GRADED_WEIGHT_PCT, so the UI does not repeat it. */
  minGradedWeightPct: number;
}

export interface CourseRiskOverview {
  /** assessed first by score desc, then not_enough_data by name. */
  courses: CourseRiskOverviewRow[];
  summary: CourseRiskSummary;
}
