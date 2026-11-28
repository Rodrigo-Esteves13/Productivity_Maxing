// Window of the "overdue check-in" (the "is this done already?" question). It lives
// outside TasksService so it can be tested without a database.

// WHOLE days a task has to be past its deadline before the app
// asks. With 0 it would ask the very next day; with 1 (default) a
// midterm from yesterday only triggers the question tomorrow. It exists because assessments
// (tests, exams) are rarely marked as done on the same day.
import { MS_PER_DAY } from '../common/time.constants';

export const OVERDUE_CHECKIN_GRACE_DAYS = 1;

export interface OverdueWindow {
  /** UTC midnight of today: only asks again if the last question is earlier than this. */
  startOfToday: Date;
  /** Only tasks with a deadline BEFORE this enter the question. */
  overdueCutoff: Date;
}

/**
 * Day in UTC, like the rest of the app (the "day" of a task is the UTC midnight
 * of that date, see date-key.util.ts). Comparing with "now" made a task of
 * TODAY (UTC midnight already past) show up as overdue first thing in the morning.
 */
export function computeOverdueWindow(
  now: Date,
  graceDays: number = OVERDUE_CHECKIN_GRACE_DAYS,
): OverdueWindow {
  const startOfToday = new Date(now);
  startOfToday.setUTCHours(0, 0, 0, 0);
  const overdueCutoff = new Date(
    startOfToday.getTime() - graceDays * MS_PER_DAY,
  );
  return { startOfToday, overdueCutoff };
}

/**
 * Value of lastOverdueCheckAt after the question is answered.
 * Without snooze (or 1 day) = now, and the question comes back tomorrow. Snoozing N days
 * stores a mark in the future (now + N-1 days): the query only includes tasks whose
 * mark is before the start of today, so it stays hidden until then.
 */
export function computeCheckedAt(now: Date, snoozeDays: number): Date {
  if (snoozeDays <= 1) return now;
  return new Date(now.getTime() + (snoozeDays - 1) * MS_PER_DAY);
}
