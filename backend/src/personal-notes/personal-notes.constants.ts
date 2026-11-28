import { MS_PER_DAY } from '../common/time.constants';

export const PERSONAL_NOTE_TITLE_MAX_LENGTH = 200;
export const PERSONAL_NOTE_BODY_MAX_LENGTH = 10_000;
export const MAX_PERSONAL_NOTES_PER_USER = 500;
// A late reminder (the cron may fail for a few hours) is still useful up to one
// day later; later than that it only shows on the page, without push.
export const PERSONAL_REMINDER_LATE_WINDOW_MS = MS_PER_DAY;
export const MAX_PERSONAL_REMINDERS_PER_RUN = 500;
// Does not allow setting reminders more than two years ahead.
export const MAX_REMINDER_AHEAD_MS = 2 * 365 * MS_PER_DAY;
export const PERSONAL_NOTES_PATH = '/notes';
export const PERSONAL_NOTE_WRITES_PER_MINUTE = 60;
