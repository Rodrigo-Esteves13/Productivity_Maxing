// Limits of the wellbeing module (mood and medication). They protect against
// unbounded growth and define the accepted scales.

// Scale of mood, energy and stress (1 = very bad/low, 5 = very good/high).
export const RATING_MIN = 1;
export const RATING_MAX = 5;

export const MAX_MOOD_NOTE_LENGTH = 500;
// Maximum window of GET /wellbeing/mood (one year).
export const MAX_MOOD_RANGE_DAYS = 366;
// How many days back recording the mood of a missing day is accepted
// (equal to MOOD_MAX_PAST_DAYS in the frontend, useMoodToday.ts).
export const MAX_MOOD_PAST_DAYS = 90;
// Days analyzed by the correlations.
export const INSIGHTS_WINDOW_DAYS = 90;
// Below this a correlation is noise: returns "not_enough_data".
export const MIN_CORRELATION_SAMPLES = 7;

// Burnout alert (see burnout.util.ts): last week vs the 3 before.
// Fits within INSIGHTS_WINDOW_DAYS, so it reuses the same query.
export const BURNOUT_RECENT_DAYS = 7;
export const BURNOUT_BASELINE_DAYS = 21;
export const BURNOUT_MIN_RECENT_LOGS = 3;
export const BURNOUT_MIN_BASELINE_LOGS = 5;
// Minimum drop (or rise, for stress) on the 1-5 scale to count.
export const BURNOUT_DROP_THRESHOLD = 0.75;
// Recent study per day >= 90% of baseline = "the load did not go down".
export const BURNOUT_LOAD_HELD_RATIO = 0.9;

export const MAX_MEDICATIONS_PER_USER = 30;
export const MAX_MEDICATION_NAME_LENGTH = 100;
export const MAX_MEDICATION_DOSAGE_LENGTH = 60;
export const MAX_TIMES_PER_MEDICATION = 8;
export const MINUTES_PER_DAY = 1440;

// The reminders cron runs every X minutes (see RemindersController).
// An intake counts as "due to notify" up to this window after the scheduled
// time; later than that it no longer makes sense to ping.
export const MEDICATION_REMINDER_WINDOW_MINUTES = 60;
// Second (and last) notice: if the intake was notified and is still not taken this
// long after the first push, sends one more. Only within the window above.
export const MEDICATION_FOLLOW_UP_DELAY_MINUTES = 15;
export const MEDICATION_PATH = '/wellbeing';

// "Tomei" (taken) button on the notification (POST /wellbeing/medications/dose-action):
// the service worker has no session or CSRF token, so the push carries a
// signed token only to mark ONE intake (see medication-dose-action.token.ts).
// Valid as long as the push itself (MEDICATION_REMINDER_WINDOW_MINUTES).
export const MEDICATION_DOSE_ACTION_PURPOSE = 'med-taken';
// Secret derivation label: this token is never valid as a session or as
// any other token signed from JWT_SECRET.
export const MEDICATION_DOSE_ACTION_KEY_LABEL = 'med-dose-action-v1';
// An HS256 JWT with these claims has ~350 characters; slack without accepting junk.
export const MAX_DOSE_ACTION_TOKEN_LENGTH = 1024;
export const DOSE_ACTION_REQUESTS_PER_MINUTE = 10;
// Cap of the memory of already used tokens (in-memory anti-replay).
export const MAX_CONSUMED_DOSE_ACTION_TOKENS = 10_000;

// "As needed" medication: one record per intake.
export const MAX_INTAKES_PER_DAY = 30;
export const MAX_INTAKE_NOTE_LENGTH = 200;
// Does not allow logging very old or future intakes.
export const MAX_INTAKE_PAST_DAYS = 30;
export const MAX_INTAKE_FUTURE_MINUTES = 5;
// Maximum window of GET /wellbeing/medications/intakes.
export const MAX_INTAKE_RANGE_DAYS = 62;
// Undo of a delete accepts old intakes (as far back as the card shows, with a
// one-day slack for the time zone).
export const MAX_INTAKE_RESTORE_PAST_DAYS = 366;

// Version of the medication legal disclaimer. Changing the disclaimer text (frontend,
// wellbeing.meds.disclaimer.*) requires bumping this number: everyone has to
// accept it again before adding medications or logging intakes.
// v2: purpose, personal use, adult age, 24 hour window.
// v3: nobody monitors the records; emergency and support numbers.
// v4: the app stopped giving warnings about combinations, limits or dependence.
export const MEDICATION_DISCLAIMER_VERSION = 4;
export const LOCALE_PATTERN = /^[a-z]{2}(-[A-Z]{2})?$/;

// Adherence history (GET /wellbeing/medications/history): one week to 3 months.
export const MAX_MEDICATION_HISTORY_DAYS = 92;

// Blood donations: only the user's own record, the app does not decide who can donate.
export const MAX_BLOOD_DONATIONS_PER_USER = 300;
export const MAX_BLOOD_DONATION_LOCATION_LENGTH = 120;
export const MAX_BLOOD_DONATION_NOTE_LENGTH = 300;
