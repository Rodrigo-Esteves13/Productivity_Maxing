import { isSafeRedirectPath } from './safeRedirect';

// Where to return after an OAuth flow (login/signup with Google,
// Discord, GitHub or linking Google Calendar). The backend always redirects
// to /auth/callback, so we save the destination before leaving.
// localStorage and not sessionStorage: on iOS the Google login may
// end in another tab and the destination was lost (e.g. invite link
// to a class group). It expires quickly so an abandoned flow does not divert
// a login on another day.
const KEY = 'post-auth-redirect';
const MAX_AGE_MS = 15 * 60 * 1000;

export function rememberPostAuthRedirect(path: string | null | undefined): void {
  try {
    if (path && isSafeRedirectPath(path)) {
      localStorage.setItem(KEY, JSON.stringify({ path, at: Date.now() }));
    } else {
      localStorage.removeItem(KEY);
    }
  } catch {
    // No storage (private mode): the default destination is used.
  }
}

/** Reads and deletes the saved destination; null if none or expired. */
export function takePostAuthRedirect(): string | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    localStorage.removeItem(KEY);
    const { path, at } = JSON.parse(raw) as { path?: unknown; at?: unknown };
    if (typeof path !== 'string' || typeof at !== 'number') return null;
    if (Date.now() - at > MAX_AGE_MS || !isSafeRedirectPath(path)) return null;
    return path;
  } catch {
    return null;
  }
}

/** Current page, to return to it after linking Google Calendar. */
export function rememberCurrentPage(): void {
  rememberPostAuthRedirect(window.location.pathname + window.location.search);
}
