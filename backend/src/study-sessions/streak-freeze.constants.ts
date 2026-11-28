// Study streak rest days (StreakFreeze) requested by the user.

// Maximum rest days per ISO week (Monday to Sunday).
export const FREEZE_MAX_PER_WEEK = 1;

// Can only be requested for today or yesterday (0 = today, 1 = yesterday).
export const FREEZE_MAX_DAYS_BACK = 1;

// GET /streak-freezes returns the rest days in this window (days).
export const FREEZE_LIST_WINDOW_DAYS = 28;

// Days of an ISO week and offset to Monday from getUTCDay
// (0 = Sunday): (day + 6) % 7 days after Monday.
export const DAYS_PER_WEEK = 7;
export const ISO_WEEK_MONDAY_SHIFT = 6;

// Per-minute request limits.
export const STREAK_FREEZE_WRITES_PER_MINUTE = 20;
export const STREAK_FREEZE_READS_PER_MINUTE = 60;
