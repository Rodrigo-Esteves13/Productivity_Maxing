import { APP_TIME_ZONE } from '../common/time.constants';
// Maximum creations + updates + removals per sync. Protects the Google
// quota and the request time: a normal 7 day sync is ~40-80.
export const MAX_OPERATIONS_PER_SYNC = 200;

// How many requests to Google run in parallel within a sync.
export const GOOGLE_CONCURRENCY = 4;

// Maximum rows removed per request in "remove all".
export const MAX_REMOVE_ALL_PER_REQUEST = 500;

// Rows listed in the confirmation modal.
export const MAX_PREVIEW_ITEMS = 40;

export const CALENDAR_TIME_ZONE = APP_TIME_ZONE;

// Marker on the events we create (extendedProperties.private): allows
// telling them apart from your personal events if ever needed.
export const PMAXING_EVENT_MARKER = 'schedule';

// Google Calendar color IDs (1 to 11).
export const COLOR_ID_BY_KIND = {
  class: '9', // blueberry (azul: escola)
  work: '5', // banana (amarelo: trabalho)
  event: '4', // flamingo (pink: one-off events, not to be confused with work)
  travel: '8', // graphite
  study: '3', // grape
  study_overtime: '11', // tomato
  holiday: '7', // peacock (day without work: holiday of the place)
} as const;

// Sync/unsync of a task with Google Calendar: each call spends Google API
// quota.
export const CALENDAR_TASK_SYNCS_PER_MINUTE = 20;

// Requests per minute for the schedule sync and .ics feed endpoints.
export const SCHEDULE_SYNC_PREVIEW_PER_MINUTE = 10;
export const SCHEDULE_SYNC_WRITE_PER_MINUTE = 3;
export const CALENDAR_FEED_ROTATE_PER_MINUTE = 10;
export const CALENDAR_FEED_READ_PER_MINUTE = 30;
