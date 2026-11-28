// Fixed Google OAuth2 endpoints used by more than one file (google.strategy.ts,
// calendar.service.ts, auth.service.ts) - centralized here instead of each one
// repeating the same literal base URL, so that they never silently diverge if they
// need to change one day (e.g. Google migrating to a new endpoint version).
export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const GOOGLE_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
export const GOOGLE_TOKENINFO_URL = 'https://oauth2.googleapis.com/tokeninfo';

// Calendar scope: the narrowest Google offers for our case. It only allows creating
// secondary calendars and managing events INSIDE them (never the events of the
// primary calendar or of other calendars of the user).
export const GOOGLE_CALENDAR_APP_SCOPE =
  'https://www.googleapis.com/auth/calendar.app.created';

// Calendar API v3 base (calendars and events).
export const GOOGLE_CALENDAR_API_URL = 'https://www.googleapis.com/calendar/v3';

// Name of the secondary calendar the app creates in the user's Google account.
export const GOOGLE_CALENDAR_NAME = 'Productivity Maxing';
