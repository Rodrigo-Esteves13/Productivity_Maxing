// Limits and windows of the /study-sessions routes.

// Requests per minute (same values as the literals that were in the controller).
// Manual writes: manual session, edit, delete.
export const STUDY_SESSION_WRITES_PER_MINUTE = 30;
// An active session sends 1 heartbeat per minute: 10 is already generous slack.
export const STUDY_SESSION_HEARTBEATS_PER_MINUTE = 10;
// "Got distracted": one request per click.
export const STUDY_SESSION_DISTRACTIONS_PER_MINUTE = 60;
// Aggregated statistics (distractions, time per Area).
export const STUDY_SESSION_STATS_PER_MINUTE = 30;

// GET /study-sessions/history?days=N
export const HISTORY_DEFAULT_DAYS = 14;
export const HISTORY_MAX_DAYS = 90;
export const HISTORY_MAX_ROWS = 300;

// GET /study-sessions/daily-totals?days=N (84 = ~12 weeks of the widget).
export const DAILY_TOTALS_DEFAULT_DAYS = 84;
export const DAILY_TOTALS_MAX_DAYS = 365;
