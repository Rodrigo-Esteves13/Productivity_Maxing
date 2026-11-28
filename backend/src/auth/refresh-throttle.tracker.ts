import { REFRESH_TOKEN_COOKIE } from './cookie.config';
import { RefreshTokenCodec } from './refresh-token.codec';
import { NON_IP_TRACKER_PREFIX } from '../common/throttle.util';

// Prefix of the throttler key when counting per device session.
export const REFRESH_SESSION_TRACKER_PREFIX = `${NON_IP_TRACKER_PREFIX}refresh-session:`;

// Codec created the first time it is needed (JWT_SECRET is already loaded by then)
// and recreated if the secret changes (tests).
let cached: { secret: string; codec: RefreshTokenCodec } | undefined;

function codecFor(secret: string): RefreshTokenCodec {
  if (cached?.secret !== secret) {
    cached = { secret, codec: new RefreshTokenCodec(secret) };
  }
  return cached.codec;
}

interface TrackedRequest {
  ip?: string;
  cookies?: Record<string, unknown>;
}

/**
 * Rate limit key of POST /auth/refresh: the device session of the refresh
 * cookie, only if the token HMAC matches (issued by this server). Without this,
 * many students behind the same campus NAT shared a single per-IP limit and got
 * 429. Missing, malformed or forged cookie: falls back to the IP (the same as
 * the default tracker), so inventing session ids gives no new limits. The route
 * per-IP ceiling (see ThrottleIpCeiling) still limits the total coming from a
 * single IP.
 */
export function refreshThrottleTracker(req: TrackedRequest): string {
  const ip = req.ip ?? '';
  const secret = process.env.JWT_SECRET;
  const raw = req.cookies?.[REFRESH_TOKEN_COOKIE];
  if (!secret || typeof raw !== 'string') return ip;
  const sessionId = codecFor(secret).parse(raw);
  return sessionId ? `${REFRESH_SESSION_TRACKER_PREFIX}${sessionId}` : ip;
}
