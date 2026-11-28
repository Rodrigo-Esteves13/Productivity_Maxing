import { Difficulty } from '@prisma/client';

// Numeric 1-5 proxy for Difficulty, used whenever the difficulty of
// a Task needs to enter a formula/feature instead of only being
// shown as a label. Shared between TasksService.findToday() (priority
// score of the daily plan) and PredictionService (feature of the duration
// prediction model). Before, it lived only as a local const in
// tasks.service.ts, extracted here the first time a second
// consumer needed exactly the same mapping.
export const DIFFICULTY_WEIGHT: Record<Difficulty, number> = {
  VERY_EASY: 1,
  EASY: 2,
  MEDIUM: 3,
  HARD: 4,
  VERY_HARD: 5,
};
