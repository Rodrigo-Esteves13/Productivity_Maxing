import { isUtcMidnight, toDateKey } from './dateKey';
// Shared week dates (timetable, shifts, copy week). All in UTC:
// see the historical comment in useSchedule.ts about the wrong day bug.

const DAYS_PER_WEEK = 7;
const SUNDAY = 0;
const DAYS_FROM_MONDAY_TO_SUNDAY = 6;

/** UTC midnight of the day the person sees on their clock. */
export function todayUtcAnchored(now: Date = new Date()): Date {
  // The only local read allowed: knowing "what day is today" for this person.
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

export function addUtcDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

/**
 * New date of a task moved to tomorrow ("+1 Day" and swipe). A task without a
 * time (UTC midnight) stays without a time: UTC midnight of tomorrow. One with
 * a time goes to tomorrow (local day) at the same local time. Before, it used LOCAL
 * midnight, which in Lisbon in summer is 23:00 UTC of the previous day: the task
 * gained the time 00:00 and some views put it on today (B-09).
 */
export function tomorrowForTask(taskDate: Date, now: Date = new Date()): Date {
  if (isUtcMidnight(taskDate)) return addUtcDays(todayUtcAnchored(now), 1);
  const result = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  result.setHours(taskDate.getHours(), taskDate.getMinutes(), taskDate.getSeconds(), taskDate.getMilliseconds());
  return result;
}

/** Monday of the week of `date` (Sunday counts for the previous week). */
export function startOfWeek(date: Date): Date {
  const day = date.getUTCDay();
  const diff = day === SUNDAY ? DAYS_FROM_MONDAY_TO_SUNDAY : day - 1;
  return addUtcDays(date, -diff);
}

export interface WeekOption {
  value: string;
  weeksFromNow: number;
}

/** Mondays of `count` weeks starting `firstOffset` weeks from today. */
export function weekStartKeys(firstOffset: number, count: number): WeekOption[] {
  const thisWeek = startOfWeek(todayUtcAnchored());
  return Array.from({ length: count }, (_, index) => {
    const weeksFromNow = firstOffset + index;
    return {
      value: toDateKey(addUtcDays(thisWeek, weeksFromNow * DAYS_PER_WEEK)),
      weeksFromNow,
    };
  });
}
