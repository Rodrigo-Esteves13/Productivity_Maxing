import { toDateKey } from './dateKey';
import { addUtcDays } from './weekDates';
import type { WorkShift } from '../types/models';

const DAYS_PER_WEEK = 7;

// Shift that is still to happen (or happens today) with the date of the
// next occurrence, or null if it is one-off and already passed.
export interface ShiftWithNextDate {
  shift: WorkShift;
  nextDate: string | null;
}

function nextOccurrenceKey(shift: WorkShift, today: Date): string | null {
  if (shift.dayOfWeek !== null) {
    const daysAhead = (shift.dayOfWeek - today.getUTCDay() + DAYS_PER_WEEK) % DAYS_PER_WEEK;
    return toDateKey(addUtcDays(today, daysAhead));
  }
  const key = shift.date?.slice(0, 10) ?? null;
  if (key === null) return null;
  return key >= toDateKey(today) ? key : null;
}

export interface OrderedShifts {
  // By order of occurrence: what happens first comes first.
  upcoming: WorkShift[];
  // One-off ones that already passed, from newest to oldest.
  past: WorkShift[];
}

/**
 * Sorts shifts by the next time they happen (and then by time of day) instead
 * of by creation order, and separates the past one-off ones.
 * `today` is UTC midnight of the person's day (see todayUtcAnchored).
 */
export function orderShiftsByOccurrence(shifts: WorkShift[], today: Date): OrderedShifts {
  const withDates: ShiftWithNextDate[] = shifts.map((shift) => ({
    shift,
    nextDate: nextOccurrenceKey(shift, today),
  }));

  const upcoming = withDates
    .filter((item): item is ShiftWithNextDate & { nextDate: string } => item.nextDate !== null)
    .sort(
      (a, b) =>
        a.nextDate.localeCompare(b.nextDate) || a.shift.startMinutes - b.shift.startMinutes,
    )
    .map((item) => item.shift);

  const past = withDates
    .filter((item) => item.nextDate === null)
    .map((item) => item.shift)
    .sort(
      (a, b) =>
        (b.date ?? '').localeCompare(a.date ?? '') || b.startMinutes - a.startMinutes,
    );

  return { upcoming, past };
}
