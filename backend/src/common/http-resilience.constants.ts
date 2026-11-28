// Timeouts and circuit breakers of the external HTTP clients. A provider that is
// down must not stall requests or the cron: each request has a maximum time
// and, after several consecutive failures, the client stops trying for a
// while (fails immediately and uses the fallback path that already existed).
import { MS_PER_MINUTE, MS_PER_SECOND } from './time.constants';

// Google Distance Matrix (commute and itinerary travel times).
export const MAPS_TIMEOUT_MS = 8 * MS_PER_SECOND;
export const MAPS_BREAKER_FAILURE_THRESHOLD = 3;
export const MAPS_BREAKER_OPEN_MS = MS_PER_MINUTE;

// Quotes (Yahoo). The timeout lives in finance.constants (QUOTE_TIMEOUT_MS).
export const QUOTE_BREAKER_FAILURE_THRESHOLD = 5;
export const QUOTE_BREAKER_OPEN_MS = 5 * MS_PER_MINUTE;

// Web push (FCM, Mozilla, Windows, Apple): one breaker per push service.
export const PUSH_TIMEOUT_MS = 10 * MS_PER_SECOND;
export const PUSH_BREAKER_FAILURE_THRESHOLD = 5;
export const PUSH_BREAKER_OPEN_MS = MS_PER_MINUTE;

// Google Calendar API (per attempt; googleFetch already retries with backoff).
export const GOOGLE_API_TIMEOUT_MS = 15 * MS_PER_SECOND;
// OAuth endpoints (token, revoke, tokeninfo, GitHub emails): timeout only.
export const OAUTH_HTTP_TIMEOUT_MS = 10 * MS_PER_SECOND;

// HTTP responses that count as a provider failure (not a request one).
export const HTTP_TOO_MANY_REQUESTS = 429;
export const HTTP_SERVER_ERROR_MIN = 500;

export function isProviderFailureStatus(status: number): boolean {
  return status === HTTP_TOO_MANY_REQUESTS || status >= HTTP_SERVER_ERROR_MIN;
}
