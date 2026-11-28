import { SetMetadata } from '@nestjs/common';
import type { ThrottlerGetTrackerFunction } from '@nestjs/throttler';
import { MS_PER_MINUTE } from './time.constants';

// Single throttler window (before, it was the literal 60000 repeated in ~80
// decorators). The limits stay on each route, which is where it is decided how
// much each one can take.
export const THROTTLE_WINDOW_MS = MS_PER_MINUTE;
export const DEFAULT_REQUESTS_PER_MINUTE = 100;

// Uso: @Throttle(perMinute(5))
export function perMinute(limit: number) {
  return { default: { limit, ttl: THROTTLE_WINDOW_MS } };
}

// Same, but counting by a key other than the IP (e.g. the device session in
// POST /auth/refresh). The tracker returns the IP when it has nothing
// better, so it is never left without a limit.
export function perMinuteTrackedBy(
  limit: number,
  getTracker: ThrottlerGetTrackerFunction,
) {
  return { default: { limit, ttl: THROTTLE_WINDOW_MS, getTracker } };
}

// Trackers that are not an IP start with this: LoggingThrottlerGuard then
// uses req.ip in the SecurityLog (a session id is not an IP).
export const NON_IP_TRACKER_PREFIX = 'tracker:';

// Per IP ceiling added to the normal limit of a route (see ThrottleIpCeiling).
export const THROTTLE_IP_CEILING_KEY = 'pmaxing:throttle-ip-ceiling';
export const IP_CEILING_KEY_SUFFIX = ':ip-ceiling';

/**
 * Per IP ceiling, per minute, for a route whose normal limit counts by
 * another key (perMinuteTrackedBy): without this, whoever rotated keys (new
 * sessions, forged cookies fall back to the IP) had no global limit. Applied
 * by LoggingThrottlerGuard, with the same window.
 */
export const ThrottleIpCeiling = (limit: number) =>
  SetMetadata(THROTTLE_IP_CEILING_KEY, limit);
