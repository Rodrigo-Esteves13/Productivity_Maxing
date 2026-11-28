// Limits of the work shifts module. All serve as protection
// against unbounded growth/CPU (see the comments on each).

// Maximum shifts created in a single request (a whole month of days).
export const MAX_SHIFTS_PER_BATCH = 31;

// Maximum shifts stored per user (recurring + one-off).
export const MAX_SHIFTS_PER_USER = 500;

// Maximum locations/commitments per user.
export const MAX_COMMITMENTS_PER_USER = 30;

// Maximum window of GET /work-shifts/range: the expansion loop is
// proportional to this, so it cannot be freely controlled
// by the client.
export const MAX_RANGE_DAYS = 62;

// Fixed days off per location: at most 6 of the 7 days (otherwise the location would
// never have possible shifts).
export const MAX_DAYS_OFF = 6;

export const MAX_BUFFER_MINUTES = 240;
export const MAX_LABEL_LENGTH = 80;
export const MAX_ADDRESS_LENGTH = 300;

// "Copy week" modes: 'one-off' repeats the one-off shifts of one
// week in another concrete week; 'fixed' turns them into weekly shifts
// (repeating every week until deleted).
export const COPY_WEEK_MODES = ['one-off', 'fixed'] as const;
export type CopyWeekMode = (typeof COPY_WEEK_MODES)[number];

// Weekday (getUTCDay) on which a week starts for this feature.
export const WEEK_START_DAY = 1;
export const DAYS_PER_WEEK = 7;

// Schedule exceptions (ScheduleException) per user, and how many days
// a single one can cover (a long vacation fits; a "forever" does not, for
// that the shift is changed).
export const MAX_EXCEPTIONS_PER_USER = 300;
// Creating and editing schedule changes (per minute).
export const SCHEDULE_EXCEPTION_WRITES_PER_MINUTE = 30;
export const MAX_EXCEPTION_DAYS = 366;
export const MAX_EXCEPTION_NOTE_LENGTH = 120;
// The list shows those not yet over and those of the last few days.
export const EXCEPTION_LIST_PAST_DAYS = 30;

// Throttle limits (requests per minute).
export const COMMITMENT_CREATES_PER_MINUTE = 20;
export const COMMITMENT_UPDATES_PER_MINUTE = 30;
export const COMMUTE_ESTIMATES_PER_MINUTE = 10;
export const WORK_SHIFT_CREATES_PER_MINUTE = 20;
export const WORK_SHIFT_COPIES_PER_MINUTE = 10;
export const WORK_SHIFT_UPDATES_PER_MINUTE = 30;
