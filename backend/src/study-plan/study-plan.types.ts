import type { CourseScenario } from './plan-scenario.util';
import type { PredictionMethod } from '../prediction/prediction.types';

export interface StudyPlanBlock {
  date: string; // YYYY-MM-DD, Lisbon time
  startMinutes: number;
  endMinutes: number;
  // 'task': study of a task. 'review': light consolidation review of
  // a course (no task; taskId is synthetic, "review:<areaId>").
  kind: 'task' | 'review';
  taskId: string;
  taskTitle: string;
  areaId: string;
  areaName: string;
  areaColorHex: string;
  // true when this block pushes the day above the daily limit.
  isOvertime: boolean;
}

// Where the estimate used for a task came from.
export type EstimateSource =
  | 'manual' // Task.estimatedMinutes tal como escrito
  | 'manual_calibrated' // manual x factor learned from history
  | 'predicted' // PredictionService model
  | 'course_history' // average of your finished tasks in this course
  | 'default'; // difficulty table (and whether it is weighted in the grade)

export interface StudyPlanTask {
  taskId: string;
  title: string;
  areaName: string;
  areaColorHex: string;
  deadline: string; // YYYY-MM-DD
  estimateMinutes: number;
  estimateSource: EstimateSource;
  loggedMinutes: number;
  // Study still left: estimate minus what is already logged.
  neededMinutes: number;
  plannedMinutes: number;
  overtimeMinutes: number;
  shortfallMinutes: number;
}

export interface StudyPlanDay {
  date: string;
  classMinutes: number;
  workMinutes: number;
  studyMinutes: number;
  // Part of studyMinutes that is consolidation review.
  reviewMinutes: number;
  overtimeMinutes: number;
  freeMinutes: number;
}

export type CapacityStatus = 'no_work' | 'on_track' | 'overtime' | 'short';

export interface StudyPlanSummary {
  status: CapacityStatus;
  neededMinutes: number;
  plannedMinutes: number;
  overtimeMinutes: number;
  shortfallMinutes: number;
  // Sum, per day, of the smaller of free time and the daily limit: how much
  // study fits without overtime.
  availableMinutes: number;
  calibrationFactor: number | null;
  predictionMethod: PredictionMethod;
}

export interface StudyPlanResult {
  // Days the plan covers in the returned blocks/days.
  horizonDays: number;
  suggestions: StudyPlanBlock[];
  tasks: StudyPlanTask[];
  days: StudyPlanDay[];
  summary: StudyPlanSummary;
  dailyLimitMinutes: number;
  overtimeExtraMinutes: number;
}

// Real data of a course, to know how much time it usually requires.
export interface CourseForecast {
  areaId: string;
  areaName: string;
  areaColorHex: string;
  studiedMinutes: number;
  completedTasks: number;
  // Average of the REAL time spent on completed tasks (null without history).
  avgMinutesPerCompletedTask: number | null;
  // Same, only for tasks weighted in the grade (midterms, tests, projects).
  avgMinutesPerGradedTask: number | null;
  pendingTasks: number;
  // Study still left on pending tasks (same estimates as the plan).
  remainingMinutes: number;
  nextDeadline: string | null;
}

export type GradeProjectionStatus =
  | 'ready' // there are pending graded tasks and at least one usable model
  | 'not_enough_data' // few completed tasks with grade and logged time
  | 'no_clear_link' // there is data, but study does not explain the grades
  | 'nothing_pending'; // no pending graded tasks

export interface GradeProjectionTask {
  taskId: string;
  title: string;
  areaId: string;
  areaName: string;
  areaColorHex: string;
  deadline: string; // YYYY-MM-DD
  weightPercentage: number;
  // Study minutes the projection is based on (the plan estimate).
  minutesBasis: number;
  // null when there is no usable model for this course.
  projectedGrade: number | null;
  rangeGrade: { low: number; high: number } | null;
  // Grade points expected for each extra study hour (>= 0).
  gainPerExtraHour: number | null;
  // Study minutes for the expected grade to reach the target. null without a target,
  // without a model, or when not even the maximum study gets the model there.
  minutesForTarget: number | null;
  targetGrade: number | null;
  basis: 'course' | 'overall' | null;
  // How many past tasks the model was fitted with.
  sampleSize: number;
  // Short explanation when projectedGrade is null.
  reason: 'not_enough_data' | 'no_clear_link' | null;
  gradeMin: number;
  gradeMax: number;
}

// Old assessment with a grade but no known study time: the user
// can enter, from memory, how much they studied, so predictions can get started.
export interface BackfillCandidate {
  taskId: string;
  title: string;
  areaName: string;
  areaColorHex: string;
  date: string; // YYYY-MM-DD
  grade: number;
  gradeMax: number;
}

export interface GradeProjectionResult {
  status: GradeProjectionStatus;
  // Completed tasks with grade and study time (all courses).
  trainingSamples: number;
  minSamplesNeeded: number;
  tasks: GradeProjectionTask[];
  backfillCandidates: BackfillCandidate[];
}

export type FocusEffectStatus =
  'not_enough_data' | 'no_variation' | 'inconclusive' | 'clear';

// Effect of a factor (focus or interest) on the grade, in scale points per
// additional factor point.
export interface FactorEffect {
  status: FocusEffectStatus;
  // Graded tasks that entered the calculation.
  sampleSize: number;
  gradePointsPerPoint: number | null;
  // Only on 'clear'.
  rangeGradePoints: { low: number; high: number } | null;
}

// Effect of focus (1 to 5) and of interest in the course (1 to 5) on the grade,
// measured on the person's own data.
export interface FocusEffectResult {
  focus: FactorEffect & {
    minSamplesNeeded: number;
    // Graded tasks left out because the sessions had no focus.
    excludedUnrated: number;
  };
  interest: FactorEffect & {
    minSamplesNeeded: number;
    minAreasNeeded: number;
    // Courses with graded tasks where you have not given interest yet.
    areasMissingInterest: number;
  };
  // Scale used for the points (that of the most recent graded task).
  scale: { min: number; max: number };
}

// Average focus (1 to 5) and average grade (% of the scale) per week.
export interface FocusTrendWeek {
  weekStart: string;
  avgFocus: number | null;
  ratedMinutes: number;
  avgGradePercent: number | null;
  gradedTasks: number;
}

export interface FocusTrendResult {
  weeks: FocusTrendWeek[];
}

// One dot per graded task: average focus before the deadline against the grade.
export interface FocusScatterPoint {
  taskId: string;
  title: string;
  areaName: string;
  date: string;
  avgFocus: number;
  ratedMinutes: number;
  gradePercent: number;
}

export interface FocusScatterResult {
  points: FocusScatterPoint[];
}

// Cartao "If all goes according to plan" (GET /study-plan/plan-scenario).
export interface PlanScenarioCourse extends CourseScenario {
  areaName: string;
  areaColorHex: string;
}

export interface PlanScenarioResult {
  gradeMin: number;
  gradeMax: number;
  // Passing grade of the scale (see getPassThreshold).
  passThreshold: number;
  courses: PlanScenarioCourse[];
}
