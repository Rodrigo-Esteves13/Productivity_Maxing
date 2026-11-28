import type { MouseEvent } from 'react';
import { ensureFreshSession } from '../api/authService';
import { rememberCurrentPage } from './postAuthRedirect';

/**
 * Opens a backend flow that requires a session (e.g. /auth/google/link-calendar)
 * by full page navigation. In that case the HTTP client cannot renew the
 * access JWT (15 min) if it has already expired, and the backend
 * answered 401 on a blank page. So it renews first (a cheap authenticated
 * request) and only then navigates. Used as the onClick of an <a href>:
 * without JS, the link keeps working as before.
 */
export async function openAuthenticatedBackendFlow(event: MouseEvent<HTMLAnchorElement>): Promise<void> {
  const href = event.currentTarget.href;
  event.preventDefault();
  rememberCurrentPage();
  try {
    await ensureFreshSession();
  } catch {
    // Without a valid session the interceptor already sends to login; navigating
    // anyway lets the backend decide (as before this function existed).
  }
  window.location.href = href;
}
