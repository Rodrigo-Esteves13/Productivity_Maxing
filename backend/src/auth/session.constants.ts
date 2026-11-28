// Session token lifetimes (see UserSessionsService and
// SessionTokenService). In a single place so that the cookie, the JWT and the
// DB never disagree.

import { MS_PER_DAY, MS_PER_SECOND } from '../common/time.constants';

const SECONDS_PER_MINUTE = 60;

// Access JWT: short, because it is not looked up in the DB on every request
// (only the 30s cache of SessionStateService). Once expired, the frontend asks
// for a new one at POST /auth/refresh without the user noticing anything.
export const ACCESS_TOKEN_TTL_SECONDS = 15 * SECONDS_PER_MINUTE;

// Refresh token: sliding validity (each refresh pushes the end back). A
// device idle for longer than this has to log in again.
export const REFRESH_TOKEN_TTL_MS = 30 * MS_PER_DAY;

// Revoked rows are kept for this long (short audit, e.g. to understand a
// token reuse) before the periodic cleanup deletes them.
export const REVOKED_SESSION_RETENTION_MS = 7 * MS_PER_DAY;

// Tolerance for a lost refresh response (tab closed, network dropped after
// the commit): during this time, the IMMEDIATELY previous token of a session
// still rotates once instead of counting as reuse. See
// UserSessionsService (memory of this instance only, lost on restart).
export const GRACE_WINDOW_MS = 2 * SECONDS_PER_MINUTE * MS_PER_SECOND;

// Cap on sessions remembered for that tolerance. When full, it forgets the
// oldest rotation (which goes back to strict behavior, never the opposite).
export const MAX_GRACE_ENTRIES = 5_000;

// Limits on what is stored about the device (see session-client.util.ts).
export const USER_AGENT_MAX_LENGTH = 255;
