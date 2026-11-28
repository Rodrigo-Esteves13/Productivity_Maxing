import { Difficulty, Effort } from '@prisma/client';

// GET /study-plan?days=N: days of blocks returned (the plan always looks
// at PLANNING_HORIZON_DAYS).
export const STUDY_PLAN_DEFAULT_DAYS = 7;
export const STUDY_PLAN_MAX_DAYS = 30;

// Requests per minute (same as the literals that were in the controller).
// Heavy reads (may train the prediction model).
export const STUDY_PLAN_READS_PER_MINUTE = 30;
export const STUDY_PLAN_SETTINGS_WRITES_PER_MINUTE = 20;

export const MINUTES_PER_DAY = 1440;

// How many days ahead the plan really looks (slots, classes, shifts).
// 4 weeks: enough for the study pace and to warn early that a deadline
// will not fit, instead of seeing only the next 7-14 days.
export const PLANNING_HORIZON_DAYS = 28;

// Tasks with a deadline up to here enter today's pace (a midterm
// 6 weeks away already asks for a few minutes a day, not only when it gets close).
export const TASK_LOOKAHEAD_DAYS = 90;

// "Active course" window for consolidation: academic tasks in this
// window (past and future) show the course is ongoing.
export const REVIEW_COURSE_PAST_DAYS = 45;
export const REVIEW_COURSE_FUTURE_DAYS = 90;
// Assessment "in sight" = within these days.
export const NEAR_DEADLINE_DAYS = 21;
// Look back to know how many days ago a course was last studied.
export const LAST_STUDIED_LOOKBACK_DAYS = 30;

// Daily study limit when the user has not chosen one yet
// (User.dailyStudyLimitMinutes null). It is a product choice: the
// greedy algorithm alone would fill every free minute of the day, which is
// exactly the overload that OverloadAlertCard already exists to flag.
export const DEFAULT_DAILY_STUDY_LIMIT_MINUTES = 240;
export const MIN_DAILY_STUDY_LIMIT_MINUTES = 30;
export const MAX_DAILY_STUDY_LIMIT_MINUTES = 720;

// How much the plan may exceed the daily limit, per day, in a second
// pass, before declaring the task impossible to fit. Everything that
// falls here is marked as overtime.
export const OVERTIME_EXTRA_MINUTES_PER_DAY = 120;

// No suggested block is shorter than this, except when it is exactly what
// is left of a task (a 10 minute remainder is still schedulable).
export const MIN_BLOCK_MINUTES = 20;

// Minimum completed tasks in a course for its average to drive the
// estimate: with only one, a bad study day becomes "the rule".
export const MIN_HISTORY_SAMPLES = 2;

// Sanity limits for any estimate (manual, calibrated or
// predicted) before entering the plan. The maximum covers a hard
// midterm with several topics (15h), more than that is almost certainly
// a typo.
export const MIN_TASK_MINUTES = 15;
export const MAX_TASK_MINUTES = 900;

// Task past its estimate but still not completed: this remainder is
// reserved instead of treating it as "no pending work".
export const MIN_REMAINING_WHEN_OVER_ESTIMATE = 30;

// Below this difference from 1.0 the calibration is not worth showing
// as "adjusted" (noise).
export const CALIBRATION_VISIBLE_DELTA = 0.05;

// Last resort estimate when the task has no manual estimate, the
// model has no data yet and the course has no history. Two tables:
// a midterm/test/project (task weighted in the grade) asks for MUCH more
// study than a standalone exercise of the same difficulty. The
// graded values start from a real case: an "easy" midterm asked for ~6h.
export const DEFAULT_MINUTES_UNGRADED: Record<Difficulty, number> = {
  VERY_EASY: 30,
  EASY: 60,
  MEDIUM: 90,
  HARD: 120,
  VERY_HARD: 180,
};

export const DEFAULT_MINUTES_GRADED: Record<Difficulty, number> = {
  VERY_EASY: 240,
  EASY: 360,
  MEDIUM: 480,
  HARD: 600,
  VERY_HARD: 780,
};

// Effort (how much work, not how hard) scales the estimates that were not
// written by the user: an easy but exhausting task asks for much more time
// than the difficulty table suggests. Task without effort = MODERATE (1x).
export const EFFORT_MULTIPLIER: Record<Effort, number> = {
  LIGHT: 0.6,
  MODERATE: 1,
  HEAVY: 1.6,
  EXHAUSTIVE: 2.5,
};

// Surprise assessment: the stored date is only the limit. The plan tries to have you
// ready within these days instead of spreading the study up to that limit.
export const SURPRISE_READY_WITHIN_DAYS = 7;
