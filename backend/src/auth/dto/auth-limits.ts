import { MS_PER_MINUTE, MS_PER_SECOND } from '../../common/time.constants';

// Limits shared by the signup and login DTOs (a single place).
// 254 = practical maximum of an email address (RFC 5321).
export const EMAIL_MAX_LENGTH = 254;
export const PASSWORD_MIN_LENGTH = 8;
// Practical limit so that the hash (scrypt/bcrypt) does not grow needlessly.
export const PASSWORD_MAX_LENGTH = 72;

// Rate limits of the session routes (per IP, per minute). Refresh has headroom for
// several tabs starting at the same time; revoking is tighter.
// Exception: refresh counts per device session (see refresh-throttle.tracker.ts),
// with a per-IP ceiling wide enough for a whole campus behind a NAT, but which
// still stops abuse.
export const REFRESH_REQUESTS_PER_MINUTE = 30;
export const REFRESH_IP_CEILING_PER_MINUTE = 300;
export const SESSION_REVOKE_REQUESTS_PER_MINUTE = 20;
export const SESSION_REVOKE_OTHERS_REQUESTS_PER_MINUTE = 5;
// "Download my security activity" export (Devices page): reads several tables, so a
// low ceiling is more than enough for normal use.
export const SECURITY_ACTIVITY_EXPORT_REQUESTS_PER_MINUTE = 5;

// API keys (x-api-key, see ApiKeyService and api-key-failure.tracker.ts).
// Short cache of a valid key for user+scope: the agent polls and each request paid
// a scrypt and a DB read. Revoking invalidates immediately on this instance; the
// short TTL covers the rest (user deleted, role change).
export const API_KEY_NAME_MAX_LENGTH = 100;
export const API_KEY_CACHE_TTL_MS = 60 * MS_PER_SECOND;
export const API_KEY_CACHE_MAX_ENTRIES = 1_000;
// lastUsed is only saved if the last write is older than this.
export const API_KEY_LAST_USED_DEBOUNCE_MS = 5 * MS_PER_MINUTE;
// API key failures per IP: past the ceiling, the request gets 429 before the
// scrypt until the window ends. Wide headroom for a misconfigured script.
export const API_KEY_FAILURE_WINDOW_MS = 10 * MS_PER_MINUTE;
export const API_KEY_MAX_FAILURES_PER_WINDOW = 20;
export const API_KEY_FAILURE_MAX_TRACKED_IPS = 10_000;
