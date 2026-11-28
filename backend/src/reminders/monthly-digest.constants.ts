import { MINUTES_PER_HOUR } from '../common/time.constants';

// Monthly email digest: sent on day 1 of each month (Lisbon time), on the
// first cron run from the start hour. The end of the window (and
// the limit to day 1) restricts the risk of resending after a restart, since the
// dedupe is in memory (no new column or table).
export const MONTHLY_DIGEST_SEND_DAY_OF_MONTH = 1;
export const MONTHLY_DIGEST_START_HOUR = 9;
export const MONTHLY_DIGEST_END_HOUR = 21;
export const MONTHLY_DIGEST_START_MINUTES =
  MONTHLY_DIGEST_START_HOUR * MINUTES_PER_HOUR;
export const MONTHLY_DIGEST_END_MINUTES =
  MONTHLY_DIGEST_END_HOUR * MINUTES_PER_HOUR;
// Users processed per page (cursor by id, stable order).
export const MONTHLY_DIGEST_USER_BATCH_SIZE = 200;
// A session forgotten open must not inflate the month (same as the weekly
// review): per session ceiling, in minutes.
export const MONTHLY_DIGEST_MAX_SESSION_MINUTES = 12 * MINUTES_PER_HOUR;
// Review page (the email button).
export const MONTHLY_DIGEST_PATH = '/period-review';
// "YYYY-MM" (month key, used in the dedupe).
export const MONTH_KEY_LENGTH = 'YYYY-MM'.length;
