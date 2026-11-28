import axios from 'axios';
import { dedupeGets } from './dedupeGets';
import { invalidateOnWrite } from './mutationInvalidation';
import { clearQueryCache } from './queryCache';
import { getCsrfToken, getSessionUserId, setCsrfToken } from './csrfStore';
import { MAINTENANCE_EVENT } from '../lib/maintenanceEvents';
import { ACCOUNT_BLOCKED_EVENT } from '../lib/accountBlockedEvents';
import { API_BASE_URL } from './apiBaseUrl';
import { loginPathAfterSessionEnded } from '../lib/appLinks';

// Create the base Axios instance
const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
  // Essential: without this the browser does not send (or store) the
  // HttpOnly session cookie on cross-origin requests (frontend and backend on
  // different domains in production).
  withCredentials: true,
});

const SAFE_METHODS = new Set(['get', 'head', 'options']);

// Identical GETs at the same time share a single network request (see dedupeGets.ts).
// Each write invalidates the GET cache (see mutationInvalidation.ts).
api.defaults.adapter = invalidateOnWrite(
  dedupeGets(axios.getAdapter(api.defaults.adapter), (config) => api.getUri(config)),
);

// Exact message the backend CsrfGuard returns on a CSRF 403. Used
// to tell "stale token" apart from a 403 for lack of permission.
const CSRF_ERROR_MESSAGE = 'Invalid or missing CSRF token.';

// Marks a request that was already retried once, to never loop.
const RETRIED_AFTER_CSRF_REFRESH = '_retriedAfterCsrfRefresh';

// Several calls may fail at the same time (e.g. two tabs, or several
// parallel requests): they share a SINGLE new token request.
// 'refreshed': new token, can retry. 'failed': no session or error.
// 'other-account': the browser session now belongs to ANOTHER user (login
// in another tab); this tab's request cannot be retried (F-05).
type CsrfRefreshResult = 'refreshed' | 'failed' | 'other-account';

let pendingCsrfRefresh: Promise<CsrfRefreshResult> | null = null;

function refreshCsrfToken(): Promise<CsrfRefreshResult> {
  if (!pendingCsrfRefresh) {
    pendingCsrfRefresh = api
      .get<{ authenticated: boolean; csrfToken?: string; userId?: string }>('/auth/csrf')
      .then((response): CsrfRefreshResult => {
        const { authenticated, csrfToken: token, userId } = response.data;
        if (!authenticated || !token) return 'failed';
        const tabUserId = getSessionUserId();
        // Old backend without userId: keeps the previous behaviour.
        if (tabUserId && userId && userId !== tabUserId) return 'other-account';
        setCsrfToken(token);
        return 'refreshed';
      })
      .catch((): CsrfRefreshResult => 'failed')
      .finally(() => {
        pendingCsrfRefresh = null;
      });
  }
  return pendingCsrfRefresh;
}

// PER-DEVICE SESSION (refresh token)
// The access JWT lasts 15 minutes. When it expires, the backend responds 401 and
// this client requests a new one at POST /auth/refresh (the refresh token lives in an
// HttpOnly cookie of that route only) and retries the original request ONCE.
const REFRESH_ENDPOINT = '/auth/refresh';
const RETRIED_AFTER_SESSION_REFRESH = '_retriedAfterSessionRefresh';
// Web Locks: several tabs of the same browser share the refresh token
// cookie, which rotates on each use. Without a queue between tabs, two tabs renewing
// at the same time sent the same token and the backend treated the second as
// reuse (and ended the session). With the lock, the second tab only sends
// after the first has received the new cookie.
const SESSION_REFRESH_LOCK = 'pmaxing-session-refresh';

export interface SessionRefreshResult {
  csrfToken: string;
  userId: string;
}

// Result of a refresh. 'lost': the server refused (401 without session/invalid
// token, 403 from the origin check), the session ended. 'transient': network,
// 429, 5xx etc.; the session may still be valid, so there is no logout.
type RefreshOutcome = { kind: 'ok'; result: SessionRefreshResult } | { kind: 'lost' } | { kind: 'transient' };

// HTTP statuses of /auth/refresh that mean "session lost".
const SESSION_LOST_STATUSES = new Set([401, 403]);

// Parallel requests of the same tab share a SINGLE refresh (single-flight).
let pendingSessionRefresh: Promise<RefreshOutcome> | null = null;

// Never rejects, so the Web Lock is always released.
function postRefresh(): Promise<RefreshOutcome> {
  return api
    .post<SessionRefreshResult>(REFRESH_ENDPOINT)
    .then((response): RefreshOutcome => ({ kind: 'ok', result: response.data }))
    .catch((error: unknown): RefreshOutcome => {
      const status = axios.isAxiosError(error) ? error.response?.status : undefined;
      return status !== undefined && SESSION_LOST_STATUSES.has(status)
        ? { kind: 'lost' }
        : { kind: 'transient' };
    });
}

function sharedRefresh(): Promise<RefreshOutcome> {
  if (!pendingSessionRefresh) {
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    const run = locks ? locks.request(SESSION_REFRESH_LOCK, postRefresh) : postRefresh();
    pendingSessionRefresh = run
      .catch((): RefreshOutcome => ({ kind: 'transient' }))
      .finally(() => {
        pendingSessionRefresh = null;
      });
  }
  return pendingSessionRefresh;
}

/**
 * Renews this device's session. Returns the CSRF token (and the session
 * owner) or null if it could not renew. Never throws.
 */
export function refreshSession(): Promise<SessionRefreshResult | null> {
  return sharedRefresh().then((outcome) => (outcome.kind === 'ok' ? outcome.result : null));
}

// Before any state-changing request, attaches the csrf token kept in
// memory. The backend compares it with the value of the csrf_token cookie
// (double-submit cookie), see CsrfGuard in the backend.
api.interceptors.request.use(
  (config) => {
    const method = config.method?.toLowerCase();
    if (method && !SAFE_METHODS.has(method)) {
      const csrfToken = getCsrfToken();
      if (csrfToken) {
        config.headers['X-CSRF-Token'] = csrfToken;
      }
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  },
);

// Endpoints used only to ASK "am I still authenticated?" (called at
// app startup, with no session established yet). A 401 here is a normal and
// expected response, not a session that "expired midway", so it must not
// trigger a reload. Without this exception, a user without cookies enters an
// infinite loop: /auth/csrf -> 401 -> reload -> /auth/csrf -> 401 -> reload...
const AUTH_CHECK_ENDPOINTS = ['/auth/csrf', '/auth/me'];

function isAuthCheckRequest(url?: string): boolean {
  if (!url) return false;
  return AUTH_CHECK_ENDPOINTS.some((endpoint) => url.includes(endpoint));
}

// LOGIN endpoints: a 401 here means "wrong credentials/code", not an
// expired session. The page shows the error and lets the user try again. Without this,
// a wrong 2FA code at /login/2fa (pathname != '/login') sent to
// /login, lost the challenge token in the fragment and never showed "Invalid
// code" (E-03 / F-02).
const LOGIN_ENDPOINTS = new Set(['/auth/login', '/auth/2fa/login', REFRESH_ENDPOINT]);

function isLoginRequest(url?: string): boolean {
  if (!url) return false;
  return LOGIN_ENDPOINTS.has(url.split('?')[0]);
}

// Listens to API responses. If the backend says the token expired (401)
// DURING a normal action (not during the startup check), we clear
// the state and send to login.
api.interceptors.response.use(
  (response) => {
    return response;
  },
  (error) => {
    const status = error.response?.status;
    const url = error.config?.url as string | undefined;

    // Checked first, and unconditionally (even for /auth/csrf and
    // /auth/me) - a maintenance window is a global app state, not
    // something specific to one request, and it should override even the
    // auth-check exemption below.
    if (status === 503 && error.response?.data?.code === 'MAINTENANCE_MODE') {
      window.dispatchEvent(
        new CustomEvent(MAINTENANCE_EVENT, {
          detail: error.response.data.message,
        }),
      );
      return Promise.reject(error);
    }

    // Account became SUSPENDED/BANNED in the middle of an already authenticated
    // session (see JwtStrategy in the backend, which runs on every request, not only
    // at login). Unlike the generic 401 below, we do NOT clear the CSRF
    // or send to /login: the session cookie remains valid for
    // JwtBlockedAwareGuard, and that is exactly what AccountBlockedGate
    // needs for the block screen itself to be able to call
    // GET /account-status/me and POST /appeals. (The "blocked right at
    // login" case is different, it does not pass here, see Login.tsx.)
    if (status === 401 && error.response?.data?.code === 'ACCOUNT_BLOCKED') {
      window.dispatchEvent(new CustomEvent(ACCOUNT_BLOCKED_EVENT));
      return Promise.reject(error);
    }

    // Stale CSRF token (e.g. login or session renewed in another tab
    // swapped the cookie): requests a new token and retries the request ONCE. Without
    // this, the old tab could not save anything until a refresh.
    const method = error.config?.method?.toLowerCase();
    const alreadyRetried = Boolean(error.config?.[RETRIED_AFTER_CSRF_REFRESH]);
    if (
      status === 403 &&
      error.response?.data?.message === CSRF_ERROR_MESSAGE &&
      error.config &&
      method &&
      !SAFE_METHODS.has(method) &&
      !alreadyRetried
    ) {
      return refreshCsrfToken().then((result) => {
        if (result === 'other-account') {
          // This tab still shows the old account: reloads to show the
          // account that actually has the session, without saving anything to it.
          console.warn('Signed in as another account in a different tab. Reloading...');
          window.location.reload();
          return Promise.reject(error);
        }
        if (result !== 'refreshed') return Promise.reject(error);
        error.config[RETRIED_AFTER_CSRF_REFRESH] = true;
        return api.request(error.config);
      });
    }

    // Access JWT expired (or session revoked): tries to renew ONCE and
    // retries the request. The login/refresh endpoints are left out (a 401
    // there is "wrong credentials" or "no session", not an expired token).
    const alreadyRefreshed = Boolean(error.config?.[RETRIED_AFTER_SESSION_REFRESH]);
    if (status === 401 && error.config && !isLoginRequest(url) && !alreadyRefreshed) {
      error.config[RETRIED_AFTER_SESSION_REFRESH] = true;
      return sharedRefresh().then((outcome) => {
        if (outcome.kind === 'lost') return handleSessionEnded(error, url);
        // Temporary failure (network, 429, 5xx): the session may be valid, so
        // there is no logout or cleanup; the caller receives the original 401.
        if (outcome.kind === 'transient') return Promise.reject(error);
        const result = outcome.result;
        const tabUserId = getSessionUserId();
        if (tabUserId && result.userId && result.userId !== tabUserId) {
          // Same case as the CSRF 403 above: the browser now has the session of
          // another account (login in another tab). Nothing is retried in this one.
          console.warn('Signed in as another account in a different tab. Reloading...');
          window.location.reload();
          return Promise.reject(error);
        }
        setCsrfToken(result.csrfToken);
        return api.request(error.config);
      });
    }

    return handleSessionEnded(error, url);
  },
);

// Session ended for good (no refresh possible): clears the state and sends
// to login, except on startup and login requests (see above).
function handleSessionEnded(error: { response?: { status?: number } }, url?: string): Promise<never> {
  const status = error.response?.status;
  if (status === 401 && !isAuthCheckRequest(url) && !isLoginRequest(url)) {
    console.warn('Session expired or unauthorized. Logging out...');
    setCsrfToken(null);
    // Nothing from this account may stay visible to whoever logs in next.
    clearQueryCache();

    // Avoids a reload if we are already there (e.g. several parallel calls
    // failing at the same time).
    if (window.location.pathname !== '/login') {
      window.location.href = loginPathAfterSessionEnded(window.location.pathname, window.location.search);
    }
  }
  return Promise.reject(error);
}

export default api;

// Some requests deliberately do NOT go through the axios `api` above:
// - useHealthCheck: must not send auth cookies or trigger the
//   logout interceptor on a 401/error, it is only an "is the backend
//   up?" ping.
// - DownloadSetupButton: fetches the vanilla .exe as ArrayBuffer, not JSON,
//   and must not carry credentials either.
// rawFetch exists so those cases share at least the same baseURL
// and a timeout, instead of each one inventing its own loose `fetch(...)`
// (see the documentation of each caller for why `api` is not used).
const RAW_FETCH_BASE_URL = API_BASE_URL;

export async function rawFetch(
  path: string,
  options: { signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<Response> {
  const { signal, timeoutMs } = options;

  if (!timeoutMs) {
    return fetch(`${RAW_FETCH_BASE_URL}${path}`, { signal });
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  // If the caller also passed its own signal, we propagate its abort
  // to our controller, so an external cancellation keeps
  // working even with the local timeout owning the AbortController.
  signal?.addEventListener('abort', () => controller.abort());

  try {
    return await fetch(`${RAW_FETCH_BASE_URL}${path}`, {
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeoutId);
  }
}
