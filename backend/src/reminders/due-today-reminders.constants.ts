import { MINUTES_PER_HOUR } from '../common/time.constants';

// Morning summary "N tasks for today": send window in Lisbon time.
// Sent on the first cron run (every 15 min) from 08:00; the end of the
// window avoids a morning summary in mid afternoon after a restart.
export const DUE_TODAY_DIGEST_START_HOUR = 8;
export const DUE_TODAY_DIGEST_END_HOUR = 12;
export const DUE_TODAY_DIGEST_START_MINUTES =
  DUE_TODAY_DIGEST_START_HOUR * MINUTES_PER_HOUR;
export const DUE_TODAY_DIGEST_END_MINUTES =
  DUE_TODAY_DIGEST_END_HOUR * MINUTES_PER_HOUR;
// Users processed per page (cursor by id, stable order).
export const DUE_TODAY_DIGEST_USER_BATCH_SIZE = 500;
export const DUE_TODAY_DIGEST_PATH = '/tasks';
