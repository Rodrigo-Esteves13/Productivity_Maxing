import { addUtcDays, startOfWeek } from './weekDates';
import { toDateKey } from './dateKey';
// Month grid of the timetable: full weeks (Monday to Sunday) that
// cover the whole month. All in UTC, same convention as weekDates.ts.

const DAYS_PER_WEEK = 7;

export interface MonthGridDay {
  key: string; // YYYY-MM-DD
  date: Date;
  inMonth: boolean;
}

/** Day 1 of the month of `date` (midnight UTC). */
export function startOfMonth(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

/** Day 1 of the month `months` months later (negative = earlier). */
export function addUtcMonths(monthStart: Date, months: number): Date {
  return new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + months, 1));
}

/**
 * Grid days: from the Monday of the week of day 1 to the Sunday of the week
 * of the last day. Gives 4 to 6 weeks (February starting on a Monday has 4).
 */
export function monthGridDays(monthStart: Date): MonthGridDay[] {
  const month = monthStart.getUTCMonth();
  const lastDay = addUtcDays(addUtcMonths(monthStart, 1), -1);
  const gridStart = startOfWeek(monthStart);
  const gridEnd = addUtcDays(startOfWeek(lastDay), DAYS_PER_WEEK - 1);

  const days: MonthGridDay[] = [];
  for (let date = gridStart; date <= gridEnd; date = addUtcDays(date, 1)) {
    days.push({ key: toDateKey(date), date, inMonth: date.getUTCMonth() === month });
  }
  return days;
}
