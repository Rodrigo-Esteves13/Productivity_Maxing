// Limits of the /predictions routes and history window of the models.

// GET /predictions/accuracy reads all tasks with an estimate: its own
// throttle (S-17), same as the other aggregated statistics.
export const PREDICTION_ACCURACY_PER_MINUTE = 30;

// B-34: duration model training and the calibration factor only look at
// tasks from the last 12 months (completed in that window, or without completedAt and
// with a date in that window). Before, they read the whole history on each request. Changes the
// sample on purpose: study habits from years ago say little about those of
// today, and the cost stops growing with usage.
export const PREDICTION_HISTORY_WINDOW_DAYS = 365;

// Trained models in memory (one per user): LRU with a cap so process memory
// does not grow with the number of users who ever requested a
// prediction. An evicted user only pays for a new training on the next request.
export const PREDICTION_MODEL_CACHE_MAX_USERS = 500;
