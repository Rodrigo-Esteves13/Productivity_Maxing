import type { RecurrenceFrequency } from '@prisma/client';

// PURE recurrence calculation (no Prisma, no clock), all in UTC, like
// the other task dates. The time of day (if the task has a time) is
// preserved because only the day/month is changed.

/** `date` + 1 step (N days/weeks/months). Short month: the day becomes the last day (31 Jan -> 28/29 Feb). */
export function addRecurrence(
  date: Date,
  frequency: RecurrenceFrequency,
  interval: number,
): Date {
  const result = new Date(date.getTime());
  const step = Math.max(1, Math.floor(interval));

  if (frequency === 'DAILY') {
    result.setUTCDate(result.getUTCDate() + step);
  } else if (frequency === 'WEEKLY') {
    result.setUTCDate(result.getUTCDate() + 7 * step);
  } else {
    const day = result.getUTCDate();
    result.setUTCDate(1);
    result.setUTCMonth(result.getUTCMonth() + step);
    const lastDayOfMonth = new Date(
      Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0),
    ).getUTCDate();
    result.setUTCDate(Math.min(day, lastDayOfMonth));
  }
  return result;
}

/**
 * Next occurrence that does NOT fall before `notBefore` (start of today): a
 * daily task completed 3 days late should not generate another one already
 * overdue. null if past the end of the series (`until`, inclusive).
 */
export function nextOccurrence(
  from: Date,
  frequency: RecurrenceFrequency,
  interval: number,
  notBefore: Date,
  until: Date | null,
): Date | null {
  let next = addRecurrence(from, frequency, interval);
  // Safety cap (a DAILY from 3 years ago is ~1100 steps).
  for (let i = 0; i < 2000 && next.getTime() < notBefore.getTime(); i++) {
    next = addRecurrence(next, frequency, interval);
  }
  if (next.getTime() < notBefore.getTime()) return null;
  if (until && next.getTime() > until.getTime()) return null;
  return next;
}
