/**
 * CSRF protection of POST /auth/refresh. The double-submit of CsrfGuard does not
 * work here: refresh happens precisely when the frontend may not have the CSRF
 * token in memory (app startup with the access JWT expired).
 * Instead:
 * - the refresh cookie is SameSite=Lax and only goes to /auth/refresh, so a
 *   third-party site can never send it on a POST;
 * - the Origin header (which browsers always set on a cross-origin POST and
 *   which JS cannot forge) must be that of the frontend (origin check
 *   recommended by OWASP).
 * A request without Origin (does not come from a browser running the app) is
 * refused.
 */
export function isAllowedRefreshOrigin(
  origin: string | undefined,
  frontendUrl: string,
): boolean {
  if (!origin) return false;
  try {
    return new URL(origin).origin === new URL(frontendUrl).origin;
  } catch {
    return false;
  }
}
