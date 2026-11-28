export interface JwtPayload {
  sub: string; // User.id (uuid)
  email: string;
  role: string;
  // Version of the user sessions when the token was issued. Old tokens (from before
  // this change) do not carry it and count as 0.
  tv?: number;
  // UserSession (device) that issued the token. Revoking that session also cuts this
  // token. Old tokens (from before per-device sessions) do not carry it and are
  // valid by the `tv` version only.
  sid?: string;
  iat?: number;
  exp?: number;
}

export interface LinkStatePayload {
  sub: string;
  purpose: 'link';
  provider: string;
  iat?: number;
  exp?: number;
}

/**
 * Issued only when login is refused due to SUSPENDED/BANNED (see
 * AuthService.accountBlockedResponse) - short lived (15 min), sent in the
 * response BODY (never as a cookie), so that the frontend can call
 * GET /account-status/me and POST /appeals via "Authorization: Bearer" WITHOUT
 * any session (see JwtBlockedAwareStrategy). Same shape as JwtPayload +
 * "purpose" to distinguish it - never accepted by the normal JwtStrategy (which
 * only reads the cookie, never the Authorization header).
 */
export interface AppealTokenPayload {
  sub: string;
  email: string;
  role: string;
  purpose: 'appeal';
  iat?: number;
  exp?: number;
}
