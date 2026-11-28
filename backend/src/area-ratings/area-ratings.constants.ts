// Scale of the personal ratings (teacher and course).
export const RATING_MIN = 1;
export const RATING_MAX = 5;

// Quadrants: like = >= 4, dislike = <= 2 (3 is neutral and is left out).
export const LIKED_MIN_RATING = 4;
export const NOT_LIKED_MAX_RATING = 2;

// Courses with both values needed for the UI to show a correlation.
export const RATING_STATS_MIN_SAMPLE = 5;

// Below this there is not even a coefficient (with 1 point there is no order).
export const MIN_PAIRS_FOR_COEFFICIENT = 2;

// Floating-point tolerance: [0.7, 0.7, 0.7] has mean 0.6999999999999998, so
// "above average" and "tie" compare with this slack, never with ===.
export const EPSILON = 1e-9;

// Decimal places of r and of the returned averages.
export const RATING_STATS_DECIMALS = 2;

// Writes (PUT/DELETE) per minute and statistics requests per minute
// (statistics aggregate several tables, like course-risk).
export const AREA_RATING_WRITES_PER_MINUTE = 60;
export const AREA_RATING_STATS_REQUESTS_PER_MINUTE = 30;
