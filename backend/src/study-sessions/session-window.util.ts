// Rules for the [start, end] interval of a session entered or corrected
// by hand. Pure (no DB) so they can be tested separately. They exist because study
// time feeds the predictions: an absurd interval ruins them.

import { MS_PER_DAY, MS_PER_MINUTE } from '../common/time.constants';

export const MAX_SESSION_MINUTES = 16 * 60;
// How far back a session can be logged.
export const MAX_BACKDATE_DAYS = 400;
// Tolerance for slightly skewed clocks between browser and server.
const FUTURE_TOLERANCE_MS = 60_000;

/** Error message, or null if the interval is acceptable. */
export function validateSessionWindow(
  start: Date,
  end: Date,
  now: Date,
): string | null {
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return 'Invalid date.';
  }
  if (end.getTime() <= start.getTime()) {
    return 'The end must be after the start.';
  }
  if (end.getTime() > now.getTime() + FUTURE_TOLERANCE_MS) {
    return 'A session cannot end in the future.';
  }
  const minutes = (end.getTime() - start.getTime()) / MS_PER_MINUTE;
  if (minutes > MAX_SESSION_MINUTES) {
    return `A session cannot be longer than ${MAX_SESSION_MINUTES / 60} hours.`;
  }
  if (start.getTime() < now.getTime() - MAX_BACKDATE_DAYS * MS_PER_DAY) {
    return `A session cannot start more than ${MAX_BACKDATE_DAYS} days ago.`;
  }
  return null;
}
