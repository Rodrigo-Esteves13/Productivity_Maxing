import { DEFAULT_ABSENCE_LIMIT_PCT } from '../schedule/absence-limit.util';

// Absence limit: a client only preference (useAbsenceLimitPref), so
// the client sends it as ?absenceLimitPct. Without it the default value applies
// (the same as the weekly absence warning).
export const ABSENCE_LIMIT_PCT_MIN = 1;
export const ABSENCE_LIMIT_PCT_MAX = 100;
export const COURSE_RISK_DEFAULT_ABSENCE_LIMIT_PCT = DEFAULT_ABSENCE_LIMIT_PCT;

// Minimum weight (in %) already graded for the course to get a risk verdict. With
// less, an isolated grade says nothing about passing or failing (only the hard
// rules, such as a grade below the component minimum, break through this minimum).
export const MIN_GRADED_WEIGHT_PCT = 10;

// Confidence of the estimate by the already graded weight (%): below MEDIUM_FROM it is
// low, below HIGH_FROM it is medium, from there on high.
export const CONFIDENCE_MEDIUM_FROM_PCT = 30;
export const CONFIDENCE_HIGH_FROM_PCT = 60;

// Safety cap on tasks read per request (a normal account has
// hundreds, this cap only protects against giant accounts).
export const MAX_TASKS_SCANNED = 5000;

// Requests per minute (the calculation aggregates several tables).
export const COURSE_RISK_REQUESTS_PER_MINUTE = 30;
