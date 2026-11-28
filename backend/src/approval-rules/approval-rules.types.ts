// Shared contract of the passing rules engine and of the failure risk
// (N45-N47). These shapes are fixed: the engine, the service, the endpoint and the
// frontend depend on them. Change only with everyone's agreement.

export type ApprovalRounding = 'NONE' | 'UP_TO_INTEGER_AT_HALF';

export type ApprovalTrack = 'CONTINUOUS' | 'EXAM' | 'RESIT';

/** Passing rules as data, with nothing hardcoded for one university. */
export interface ApprovalRules {
  presetKey: string | null;
  scaleMin: number;
  scaleMax: number;
  /** Final grade (already rounded) from which one passes. */
  passMark: number;
  /** UP_TO_INTEGER_AT_HALF: 9.5 -> 10, 9.4 -> 9. NONE: no rounding. */
  rounding: ApprovalRounding;
  /** No assessed component may be below this. null = no rule. */
  componentMinGrade: number | null;
  /** Secondary threshold (e.g. 8). null = no rule. */
  secondThreshold: number | null;
  /** Maximum number of components below secondThreshold (e.g. 1). */
  maxBelowSecondThreshold: number | null;
  /** Existing exam/resit tracks. Worth 100%, a single attempt. */
  hasExamTrack: boolean;
  hasResitTrack: boolean;
  /**
   * Extra user rules, added to the two fixed ones (componentMinGrade and the
   * secondThreshold quota). Absent or [] = none. See custom-rules.ts.
   */
  customRules?: CustomRule[];
}

/**
 * MAX_BELOW: at most `maxBelow` components (filtered by labelContains)
 *            below `threshold`.
 * GROUP_AVG_MIN: the weighted average of the components (filtered by
 *            labelContains) has to be >= `threshold`. maxBelow = null.
 * labelContains: text (ignoring case/accents) that the component name has
 * to contain; null = all components.
 */
export type CustomRuleKind = 'MAX_BELOW' | 'GROUP_AVG_MIN';

export interface CustomRule {
  kind: CustomRuleKind;
  threshold: number;
  maxBelow: number | null;
  labelContains: string | null;
}

export interface RiskComponentInput {
  label: string;
  /** Weight in % (0-100). */
  weightPct: number;
  /** null = not assessed yet. */
  grade: number | null;
}

export interface CourseRiskInput {
  areaId: string;
  areaName: string;
  colorHex: string;
  rules: ApprovalRules;
  components: RiskComponentInput[];
  /** Minutes studied vs estimated (only counts if both exist). */
  studiedMinutes: number | null;
  estimatedMinutes: number | null;
  /** Percentage of absences and the user's limit. */
  absenceSharePct: number | null;
  absenceLimitPct: number | null;
  postponedCount: number;
  /** Teacher: user average with this teacher vs in the other courses. */
  teacher: {
    name: string;
    avgWithTeacher: number;
    avgOthers: number;
    sampleWithTeacher: number;
  } | null;
}

export type RiskLevel = 'low' | 'medium' | 'high' | 'extreme';

export type RiskReasonCode =
  | 'COMPONENT_BELOW_MIN'
  | 'TOO_MANY_BELOW_SECOND_THRESHOLD'
  | 'IMPOSSIBLE_ON_REMAINING'
  | 'HIGH_NEED_ON_REMAINING'
  | 'LOW_AVERAGE_SO_FAR'
  | 'LOW_STUDY_TIME'
  | 'ABSENCE_NEAR_LIMIT'
  | 'ABSENCE_OVER_LIMIT'
  | 'POSTPONED_TASKS'
  | 'TEACHER_HISTORY_LOWER'
  | 'CUSTOM_RULE_VIOLATED'
  | 'ONLY_EXAM_TRACK_LEFT'
  | 'REMAINING_UNCERTAINTY'
  | 'REMAINING_UNCERTAINTY_MIN'
  | 'REMAINING_UNCERTAINTY_BASIC';

/** The UI translates by code; params feed the interpolation. */
export interface RiskReason {
  code: RiskReasonCode;
  params: Record<string, string | number>;
}

export interface CourseRisk {
  areaId: string;
  areaName: string;
  colorHex: string;
  /** 0 (no risk) to 100 (failing practically certain). */
  score: number;
  level: RiskLevel;
  /** Track in which the student can still pass without an exam; EXAM/RESIT if continuous assessment is no longer enough. */
  track: ApprovalTrack;
  reasons: RiskReason[];
  /** Final grade projected from what exists (rounded), or null. */
  currentAverage: number | null;
  gradedWeightPct: number;
  remainingWeightPct: number;
  /** Average needed on the remaining weight to reach passMark, or null. */
  neededOnRemaining: number | null;
}

/**
 * Pure functions of the engine (risk-engine.ts), fixed names:
 *   applyRounding(value, rules): number
 *   computeCourseRisk(input: CourseRiskInput): CourseRisk | null
 * computeCourseRisk returns null when there is no data to justify a
 * verdict (no assessed component, nothing else).
 *
 * Service (approval-rules.service.ts):
 *   resolveRulesForArea(userId, areaId): Promise<ApprovalRules>
 *   (course override > program rules > generic preset).
 * Endpoint: GET /course-risk -> CourseRisk[] (sorted by score desc).
 */
