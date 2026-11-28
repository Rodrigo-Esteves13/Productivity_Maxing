import { FULL_PERCENT } from './percent';

// Self-generated weekly challenge: the target comes from the average of the last 3
// full weeks (+1 to push a little), only with tasks the Dashboard already has.

export const WEEKLY_CHALLENGE_HISTORY_WEEKS = 3;
export const WEEKLY_CHALLENGE_MIN_TARGET = 3;
export const WEEKLY_CHALLENGE_MAX_TARGET = 15;
// Target when there is no history yet.
export const WEEKLY_CHALLENGE_DEFAULT_TARGET = 5;
// Variants of the encouragement sentence per state (weeklyChallenge.line.<state>.<n>).
export const WEEKLY_CHALLENGE_LINE_VARIANTS = 3;
const TARGET_STRETCH = 1;
const DAYS_PER_WEEK = 7;
const MONDAY = 1;
const SUNDAY = 0;

export type WeeklyChallengeStatus = 'inProgress' | 'done' | 'noHistory';

export interface WeeklyChallenge {
  target: number;
  progress: number;
  percent: number;
  // Days left in the week, counting today (1 to 7).
  daysLeft: number;
  status: WeeklyChallengeStatus;
}

interface TaskLike {
  progressStatus?: string;
  completedAt?: string | null;
}

// Monday 00:00 (local time) of the week of `now`, shifted `weeksBack` weeks.
function localWeekStart(now: Date, weeksBack = 0): Date {
  const day = now.getDay();
  const back = day === SUNDAY ? DAYS_PER_WEEK - MONDAY : day - MONDAY;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - back - weeksBack * DAYS_PER_WEEK);
}

export function clampTarget(value: number): number {
  return Math.min(WEEKLY_CHALLENGE_MAX_TARGET, Math.max(WEEKLY_CHALLENGE_MIN_TARGET, value));
}

export function computeWeeklyChallenge(tasks: readonly TaskLike[], now: Date): WeeklyChallenge {
  const weekStart = localWeekStart(now).getTime();
  const historyStart = localWeekStart(now, WEEKLY_CHALLENGE_HISTORY_WEEKS).getTime();
  let progress = 0;
  let history = 0;
  for (const task of tasks) {
    if (task.progressStatus !== 'COMPLETED' || !task.completedAt) continue;
    const completed = new Date(task.completedAt).getTime();
    if (Number.isNaN(completed)) continue;
    if (completed >= weekStart) progress += 1;
    else if (completed >= historyStart) history += 1;
  }

  const hasHistory = history > 0;
  const target = hasHistory
    ? clampTarget(Math.round(history / WEEKLY_CHALLENGE_HISTORY_WEEKS) + TARGET_STRETCH)
    : WEEKLY_CHALLENGE_DEFAULT_TARGET;

  const day = now.getDay();
  const daysSinceMonday = day === SUNDAY ? DAYS_PER_WEEK - MONDAY : day - MONDAY;
  let status: WeeklyChallengeStatus = 'inProgress';
  if (progress >= target) status = 'done';
  else if (!hasHistory) status = 'noHistory';

  return {
    target,
    progress,
    percent: Math.min(FULL_PERCENT, (progress / target) * FULL_PERCENT),
    daysLeft: DAYS_PER_WEEK - daysSinceMonday,
    status,
  };
}
