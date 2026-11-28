// Keeps the csrf token only in memory (never in localStorage/sessionStorage),
// precisely so it is not exposed to an XSS: the same reason the
// JWT stopped going to localStorage. It is lost on page refresh,
// but AuthProvider already handles that (requests a new one at /auth/csrf at startup).

let csrfToken: string | null = null;

export function setCsrfToken(token: string | null) {
  csrfToken = token;
}

export function getCsrfToken(): string | null {
  return csrfToken;
}

// Id of the user THIS tab shows (set by AuthProvider). The HTTP client
// compares it with the session owner before retrying a request after a CSRF
// 403: if another tab logged in with another account, this tab's request must not
// be saved to that account (F-05).
let sessionUserId: string | null = null;

export function setSessionUserId(id: string | null) {
  sessionUserId = id;
}

export function getSessionUserId(): string | null {
  return sessionUserId;
}
