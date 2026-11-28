import type { StreakFreezeStatus } from '../api/streakFreezesService';

// What the "Use a rest day" button shows for today.
// - active: today is already a rest day (shows the state and allows undoing);
// - available: can request it (no session today and a slot left this week);
// - hidden: not possible (already studied today or weekly limit used up).
export type RestDayView = 'active' | 'available' | 'hidden';

export function restDayView(status: StreakFreezeStatus | null): RestDayView {
  if (!status) return 'hidden';
  if (status.todayFreezeId) return 'active';
  return status.canFreezeToday ? 'available' : 'hidden';
}

// How many rest days are still left this week (never negative).
export function restDaysLeft(status: StreakFreezeStatus): number {
  return Math.max(0, status.maxPerWeek - status.usedThisWeek);
}
