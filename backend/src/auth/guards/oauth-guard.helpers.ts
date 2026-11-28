import { randomBytes } from 'crypto';
import { safeEqual } from '../../common/safe-equal.util';
import type { Request, Response } from 'express';
import { Provider } from '@prisma/client';
import { AuthService } from '../auth.service';
import {
  OAUTH_LOGIN_STATE_COOKIE,
  oauthLoginStateCookieOptions,
  isSecureCookieEnv,
} from '../cookie.config';

// The Google/GitHub/Discord *AuthGuard each had the same copied logic: generate a
// random state and keep it in an httpOnly cookie at the start of the flow, and do
// not touch anything on the callback (let the Strategy use the state that already
// came from the provider). Centralized here so that the 3 guards stop silently
// diverging if only one of them gets fixed one day.
//
// Login CSRF protection: the random state is sent to the provider and returned on
// the callback; the corresponding Strategy compares it with this cookie before
// accepting the login.
//
// `extraOptions` covers provider-specific parameters that must go both at the
// start and on the callback (e.g. Google accessType/prompt).
export function buildLoginAuthenticateOptions(
  request: Request,
  response: Response,
  extraOptions: Record<string, unknown> = {},
): Record<string, unknown> {
  if (request.query.code) {
    return extraOptions;
  }

  const state = randomBytes(16).toString('hex');
  // httpOnly/secure are repeated here explicitly (on top of what
  // oauthLoginStateCookieOptions() already sets) only so that CodeQL can statically
  // confirm both flags without having to cross the function call - the actual
  // behaviour does not change, the values come from there.
  response.cookie(OAUTH_LOGIN_STATE_COOKIE, state, {
    ...oauthLoginStateCookieOptions(),
    httpOnly: true,
    secure: isSecureCookieEnv(),
  });
  return { state, ...extraOptions };
}

// The Google/GitHub/Discord *LinkGuard had the same copied logic: generate the
// signed state (createLinkState) from the user already authenticated by the
// JwtAuthGuard applied before these guards on the route, varying only the Provider
// and the requested scope.
export function buildLinkAuthenticateOptions(
  authService: AuthService,
  request: Request & { user: { id: string } },
  provider: Provider,
  scope: string[],
): Record<string, unknown> {
  const state = authService.createLinkState(request.user.id, provider);
  return { state, scope };
}

/**
 * Compares the `state` returned by the OAuth provider with the value kept in the
 * oauth_login_state cookie, in constant time - the same defence in depth already
 * used by CsrfGuard (see csrf.guard.ts) for the double-submit cookie
 * comparison. The state is not as sensitive as a password, but it is the only
 * thing separating a legitimate login from a login CSRF (RFC 6749 §10.12), and
 * comparing with `!==`/`===` leaves (in theory) a timing side channel about how
 * many leading bytes match. The 3 Strategies (Google/GitHub/Discord) each used
 * their own direct comparison - centralized here so that they do not diverge
 * again.
 */
export function isValidLoginState(
  cookieState: string | undefined,
  returnedState: string | undefined,
): boolean {
  if (!cookieState || !returnedState) return false;

  return safeEqual(cookieState, returnedState);
}
