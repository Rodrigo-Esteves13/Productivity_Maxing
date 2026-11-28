import type { CookieOptions } from 'express';
import { REFRESH_TOKEN_TTL_MS } from './session.constants';

const FIVE_MINUTES_MS = 5 * 60 * 1000;

// The refresh token is only sent to this route (restricted Path): it never travels
// on the other requests of the app.
export const REFRESH_TOKEN_PATH = '/auth/refresh';

const isProd = process.env.NODE_ENV === 'production';

// Allows testing the "production" image locally without HTTPS (local docker
// compose prod) without touching NODE_ENV - which still controls everything else
// (swagger off, logging, etc). Without this env var set explicitly, it always
// stays === isProd, so Render never becomes less secure by default - only an
// explicit COOKIE_SECURE=false in the local compose unlocks this.
const cookieSecureOverride = process.env.COOKIE_SECURE;
const isSecureCookies =
  cookieSecureOverride !== undefined ? cookieSecureOverride === 'true' : isProd;

export function isSecureCookieEnv(): boolean {
  return isSecureCookies;
}

// __Host- prefix: the browser only accepts the cookie if it is Secure, Path=/ and
// WITHOUT a Domain attribute, and it prevents a sibling subdomain (app.pmaxing.pt,
// or a forgotten subdomain of pmaxing.pt) from setting a cookie with the same name
// over it ("cookie tossing"). Only used when cookies are Secure (in development,
// without HTTPS, the browser would reject the prefix). The frontend never reads
// these cookies by name, so the whole change stays here.
const HOST_PREFIX = isSecureCookies ? '__Host-' : '';
// The refresh token cookie has Path=/auth/refresh, which the __Host- prefix forbids
// (it requires Path=/). __Secure- still enforces Secure, and the cookie carries no
// Domain, so it remains bound to the API host.
const SECURE_PREFIX = isSecureCookies ? '__Secure-' : '';

export const ACCESS_TOKEN_COOKIE = `${HOST_PREFIX}access_token`;
export const CSRF_COOKIE = `${HOST_PREFIX}csrf_token`;
export const OAUTH_LOGIN_STATE_COOKIE = `${HOST_PREFIX}oauth_login_state`;
export const REFRESH_TOKEN_COOKIE = `${SECURE_PREFIX}refresh_token`;

// Frontend (app.pmaxing.pt) and API (api.pmaxing.pt) are on the SAME site, so
// 'lax' is enough for the frontend to send the cookies on its requests, and the
// browser stops sending them on requests initiated by other sites. 'none' would
// only be needed with frontend and API on different sites.
const SESSION_SAME_SITE = 'lax' as const;

// The JWT inside is only valid for 15 minutes (ACCESS_TOKEN_TTL_SECONDS), but the
// cookie lasts as long as the refresh one: logout needs to read the `sid` claim of
// an already expired JWT to know which session to end (the signature is still
// verified). An expired JWT never authenticates anything.
export function accessTokenCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: isSecureCookies,
    sameSite: SESSION_SAME_SITE,
    path: '/',
    maxAge: REFRESH_TOKEN_TTL_MS,
  };
}

// Same validity as the refresh: after a refresh the frontend gets the same CSRF
// token again (the cookie is reused, see AuthController.refresh).
export function csrfCookieOptions(): CookieOptions {
  return {
    httpOnly: false,
    secure: isSecureCookies,
    sameSite: SESSION_SAME_SITE,
    path: '/',
    maxAge: REFRESH_TOKEN_TTL_MS,
  };
}

export function refreshTokenCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: isSecureCookies,
    sameSite: SESSION_SAME_SITE,
    path: REFRESH_TOKEN_PATH,
    maxAge: REFRESH_TOKEN_TTL_MS,
  };
}

// Deleting a cookie requires the same Path it was created with.
export function clearRefreshCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: isSecureCookies,
    sameSite: SESSION_SAME_SITE,
    path: REFRESH_TOKEN_PATH,
  };
}

export function oauthLoginStateCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: isSecureCookies,
    sameSite: 'lax',
    path: '/',
    maxAge: FIVE_MINUTES_MS,
  };
}

export function clearCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: isSecureCookies,
    sameSite: SESSION_SAME_SITE,
    path: '/',
  };
}
