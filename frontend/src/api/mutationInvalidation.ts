import type { AxiosAdapter } from 'axios';
import { forgetInFlightGets } from './dedupeGets';
import { invalidateQueries, trackWrite } from './queryCache';

declare module 'axios' {
  interface AxiosRequestConfig {
    // 'patched': the service itself corrects the cache "last known"
    // after the write succeeds (see catalogCache.ts). The normal cache is
    // invalidated anyway.
    cacheEffect?: 'patched';
  }
}

// Writes that certainly do not change tasks, areas, metadata or the "Today"
// card (agenda, shifts, study plan). Everything not here
// invalidates the whole cache: a new route is safe by default, at
// most it costs one extra request.
const CACHE_NEUTRAL_PREFIXES: readonly string[] = [
  '/telemetry',
  '/feedback',
  '/push',
  '/finance',
  '/wellbeing',
  '/social',
  '/friend-code-requests',
  '/admin/social',
  '/admin/banned-ips',
  '/admin/security-logs',
  '/notebook',
  '/flashcards',
  '/quizzes',
  '/pads',
  '/notes',
  '/appeals',
  '/area-ratings',
  '/streak-freezes',
  '/agent/config',
  '/auth/refresh',
  '/auth/api-keys',
  '/auth/sessions',
  '/auth/2fa/setup',
  '/auth/2fa/confirm',
  '/auth/2fa/disable',
  '/auth/me/avatar',
  '/auth/me/password',
  '/auth/resend-verification',
  '/auth/forgot-password',
];

// Pulses of the active study session (every minute and every distraction): only
// touch the session itself.
const CACHE_NEUTRAL_PATTERNS: readonly RegExp[] = [/^\/study-sessions\/[^/]+\/(heartbeat|distraction)$/];

const SAFE_METHODS = new Set(['get', 'head', 'options']);

// Request path without query, without origin and with "/" at the start.
export function mutationPath(url: string | undefined): string {
  if (!url) return '/';
  let path = url;
  if (/^https?:\/\//i.test(path)) {
    try {
      path = new URL(path).pathname;
    } catch {
      return path;
    }
  }
  path = path.split(/[?#]/)[0];
  return path.startsWith('/') ? path : `/${path}`;
}

export function isCacheNeutralMutation(path: string): boolean {
  return (
    CACHE_NEUTRAL_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`)) ||
    CACHE_NEUTRAL_PATTERNS.some((pattern) => pattern.test(path))
  );
}

/**
 * Wraps the adapter: each write (POST, PATCH, PUT, DELETE) that is not
 * neutral invalidates the GET cache at the start (nobody reads data from before the
 * write while it runs) and again at the end, on success or error (a
 * request started during the write is never stored, see trackWrite). The
 * notice to other tabs only goes out at the end, when the write is already saved.
 * Any write, neutral or not, also releases the in-flight GETs at the start and
 * end (dedupeGets.ts): even a neutral route changes its own GETs.
 */
export function invalidateOnWrite(network: AxiosAdapter): AxiosAdapter {
  return (config) => {
    const method = (config.method ?? 'get').toLowerCase();
    if (SAFE_METHODS.has(method)) return network(config);
    forgetInFlightGets();
    if (isCacheNeutralMutation(mutationPath(config.url))) return network(config).finally(forgetInFlightGets);
    const keepLastKnown = config.cacheEffect === 'patched';
    invalidateQueries(undefined, { keepLastKnown, broadcast: false });
    const endWrite = trackWrite();
    return network(config).then(
      (response) => {
        endWrite();
        forgetInFlightGets();
        invalidateQueries(undefined, { keepLastKnown });
        return response;
      },
      (error: unknown) => {
        endWrite();
        forgetInFlightGets();
        // Without a reliable response, the service correction does not run: forget everything.
        invalidateQueries(undefined, { keepLastKnown: false });
        throw error;
      },
    );
  };
}
