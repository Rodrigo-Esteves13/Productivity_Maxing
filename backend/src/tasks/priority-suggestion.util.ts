import {
  DateCertainty,
  Difficulty,
  Effort,
  ProgressStatus,
} from '@prisma/client';
import { hasFirmDate } from '../common/task-readiness.util';
import { MS_PER_DAY } from '../common/time.constants';

// Keys of the Priority catalog (see prisma/scripts/seed-priorities.ts). The
// suggestion is never applied on its own: the user decides the priority.
export const SUGGESTED_PRIORITY = {
  LOW: 'LOW',
  MEDIUM: 'MEDIUM',
  HIGH: 'HIGH',
} as const;
export type SuggestedPriorityKey =
  (typeof SUGGESTED_PRIORITY)[keyof typeof SUGGESTED_PRIORITY];

// Points per signal; the sum decides the level (see LEVEL_MIN_SCORE).
export const SUGGESTION_RULES = {
  // [up to N days, points], from most urgent to least; overdue = first.
  deadlineDays: [
    { maxDays: 2, points: 3 },
    { maxDays: 7, points: 2 },
    { maxDays: 14, points: 1 },
  ],
  // [from N postponements, points], from largest to smallest.
  postponed: [
    { min: 3, points: 2 },
    { min: 1, points: 1 },
  ],
  // [from N % of the grade, points].
  weight: [
    { min: 30, points: 2 },
    { min: 15, points: 1 },
  ],
  difficultyPoints: {
    [Difficulty.VERY_EASY]: 0,
    [Difficulty.EASY]: 0,
    [Difficulty.MEDIUM]: 0,
    [Difficulty.HARD]: 1,
    [Difficulty.VERY_HARD]: 1,
  } as Record<Difficulty, number>,
  effortPoints: {
    [Effort.LIGHT]: 0,
    [Effort.MODERATE]: 0,
    [Effort.HEAVY]: 1,
    [Effort.EXHAUSTIVE]: 1,
  } as Record<Effort, number>,
} as const;

const LEVEL_MIN_SCORE: ReadonlyArray<{
  min: number;
  key: SuggestedPriorityKey;
}> = [
  { min: 6, key: SUGGESTED_PRIORITY.HIGH },
  { min: 3, key: SUGGESTED_PRIORITY.MEDIUM },
  { min: 0, key: SUGGESTED_PRIORITY.LOW },
];

export interface PrioritySuggestionInput {
  date: Date;
  dateCertainty: DateCertainty;
  progressStatus: ProgressStatus;
  postponedCount: number;
  weightPercentage: number | null;
  difficulty: Difficulty;
  effort: Effort | null;
}

export function scorePriority(
  task: PrioritySuggestionInput,
  now: Date,
): number {
  let score = 0;
  if (hasFirmDate(task.dateCertainty)) {
    const days = (task.date.getTime() - now.getTime()) / MS_PER_DAY;
    const rule = SUGGESTION_RULES.deadlineDays.find((r) => days <= r.maxDays);
    score += rule?.points ?? 0;
  }
  score +=
    SUGGESTION_RULES.postponed.find((r) => task.postponedCount >= r.min)
      ?.points ?? 0;
  score +=
    SUGGESTION_RULES.weight.find((r) => (task.weightPercentage ?? 0) >= r.min)
      ?.points ?? 0;
  score += SUGGESTION_RULES.difficultyPoints[task.difficulty] ?? 0;
  score += task.effort ? (SUGGESTION_RULES.effortPoints[task.effort] ?? 0) : 0;
  return score;
}

/**
 * Priority the system would predict now, only as a suggestion. null when the
 * task is completed (has no priority) or when it already matches the current one.
 */
export function suggestPriorityKey(
  task: PrioritySuggestionInput,
  currentKey: string | null,
  now: Date = new Date(),
): SuggestedPriorityKey | null {
  if (task.progressStatus === ProgressStatus.COMPLETED) return null;
  const score = scorePriority(task, now);
  const key = LEVEL_MIN_SCORE.find((l) => score >= l.min)!.key;
  return key === currentKey ? null : key;
}
