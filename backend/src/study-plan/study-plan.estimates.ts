import { Difficulty, Effort } from '@prisma/client';
import {
  CALIBRATION_VISIBLE_DELTA,
  DEFAULT_MINUTES_GRADED,
  DEFAULT_MINUTES_UNGRADED,
  EFFORT_MULTIPLIER,
  MAX_TASK_MINUTES,
  MIN_REMAINING_WHEN_OVER_ESTIMATE,
  MIN_TASK_MINUTES,
} from './study-plan.constants';
import type { EstimateSource } from './study-plan.types';
import { clamp } from './study-plan.scheduler';

export interface EstimateInput {
  manualMinutes: number | null;
  predictedMinutes: number | null;
  // Real average of your completed tasks in this course (same kind of
  // weight: graded or ungraded). null without history.
  courseHistoryMinutes: number | null;
  difficulty: Difficulty;
  // null = MODERATE (no scaling).
  effort: Effort | null;
  isGraded: boolean;
}

export interface ResolvedEstimate {
  minutes: number;
  source: EstimateSource;
}

type EstimateStrategy = (
  input: EstimateInput,
  calibrationFactor: number | null,
) => ResolvedEstimate | null;

const fromManual: EstimateStrategy = (input, calibrationFactor) => {
  if (!input.manualMinutes || input.manualMinutes <= 0) return null;

  const factor = calibrationFactor ?? 1;
  const isCalibrated = Math.abs(factor - 1) >= CALIBRATION_VISIBLE_DELTA;
  return {
    minutes: input.manualMinutes * (isCalibrated ? factor : 1),
    source: isCalibrated ? 'manual_calibrated' : 'manual',
  };
};

const fromPrediction: EstimateStrategy = (input) =>
  input.predictedMinutes && input.predictedMinutes > 0
    ? { minutes: input.predictedMinutes, source: 'predicted' }
    : null;

const fromCourseHistory: EstimateStrategy = (input) =>
  input.courseHistoryMinutes && input.courseHistoryMinutes > 0
    ? { minutes: input.courseHistoryMinutes, source: 'course_history' }
    : null;

const fromDifficulty: EstimateStrategy = (input) => {
  const table = input.isGraded
    ? DEFAULT_MINUTES_GRADED
    : DEFAULT_MINUTES_UNGRADED;
  return { minutes: table[input.difficulty], source: 'default' };
};

// Order = confidence: what the user wrote (adjusted by their
// history), then the model trained on their sessions, then the average
// of what they already spent on this course, and only last the generic guess.
const STRATEGIES: EstimateStrategy[] = [
  fromManual,
  fromPrediction,
  fromCourseHistory,
  fromDifficulty,
];

// What the user wrote already accounts for the work the task requires; only the
// guesses (model, course history, table) get the effort scaling.
const USER_WRITTEN_SOURCES: ReadonlySet<EstimateSource> = new Set([
  'manual',
  'manual_calibrated',
]);

export function resolveEstimate(
  input: EstimateInput,
  calibrationFactor: number | null,
): ResolvedEstimate {
  const effortScale = input.effort ? EFFORT_MULTIPLIER[input.effort] : 1;
  for (const strategy of STRATEGIES) {
    const resolved = strategy(input, calibrationFactor);
    if (resolved) {
      const scale = USER_WRITTEN_SOURCES.has(resolved.source) ? 1 : effortScale;
      return {
        minutes: Math.round(
          clamp(resolved.minutes * scale, MIN_TASK_MINUTES, MAX_TASK_MINUTES),
        ),
        source: resolved.source,
      };
    }
  }
  // Unreachable (fromDifficulty always returns), but keeps the type closed.
  return { minutes: MIN_TASK_MINUTES, source: 'default' };
}

/** Study time still remaining, given what is already logged in sessions. */
export function computeNeededMinutes(
  estimateMinutes: number,
  loggedMinutes: number,
): number {
  const remaining = estimateMinutes - loggedMinutes;
  return remaining > 0 ? remaining : MIN_REMAINING_WHEN_OVER_ESTIMATE;
}
