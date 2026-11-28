import { Injectable, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { SessionRevokeReason, type User } from '@prisma/client';
import { AuthService } from '../auth.service';
import {
  UserSessionsService,
  type SessionClientInfo,
} from './user-sessions.service';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthenticatedUser } from '../interfaces/authenticated-user.interface';
import { isSessionCurrent } from '../session-version.util';
import { isWellFormedCsrfToken } from '../csrf-token.util';
import { getFrontendUrl } from '../../config/app.config';
import {
  ACCESS_TOKEN_COOKIE,
  CSRF_COOKIE,
  OAUTH_LOGIN_STATE_COOKIE,
  REFRESH_TOKEN_COOKIE,
  accessTokenCookieOptions,
  csrfCookieOptions,
  clearCookieOptions,
  clearRefreshCookieOptions,
  refreshTokenCookieOptions,
} from '../cookie.config';

// Frontend URL to redirect to after the OAuth callback. Adjust in production to the
// real domain (Netlify).
const FRONTEND_URL = getFrontendUrl();

type CookieJar = Record<string, string | undefined>;

// Response of GET /auth/csrf (see resumeSession).
export type SessionCsrfState =
  | { authenticated: false; refreshable?: boolean }
  | { authenticated: true; csrfToken: string; userId: string };

// Request data stored (reduced) in the device session.
function clientInfo(req: Request): SessionClientInfo {
  return {
    ip: req.ip,
    userAgent: req.headers['user-agent'],
    method: req.method,
    path: req.path,
  };
}

function cookiesOf(req: Request): CookieJar {
  return (req.cookies ?? {}) as CookieJar;
}

/**
 * Browser session by cookie: creates, continues, rotates and ends the device
 * session (UserSession) and issues/clears the cookies of the access JWT, the
 * refresh token and CSRF. AuthController only orchestrates; the session rules
 * live here so they can be tested without the controller.
 */
@Injectable()
export class SessionCookieService {
  // Same logger name the controller used: the log lines do not change.
  private readonly logger = new Logger('RequestLog');

  constructor(
    private readonly authService: AuthService,
    private readonly userSessions: UserSessionsService,
    private readonly prisma: PrismaService,
  ) {}

  // Sets the session cookies (JWT + refresh + CSRF) and returns the csrfToken in the
  // body, for the login/register flows that respond directly to the frontend (the
  // frontend does not need to read cookies by hand, it just keeps the value returned
  // here in memory).
  async establishSession(
    user: User,
    req: Request,
    res: Response,
  ): Promise<{ csrfToken: string }> {
    await this.startDeviceSession(user, req, res);
    const csrfToken = this.authService.generateCsrfToken();
    res.cookie(CSRF_COOKIE, csrfToken, csrfCookieOptions());

    this.logger.log(
      `Login (email/password) - user: id=${user.id}, role=${user.role}`,
    );

    return { csrfToken };
  }

  // Same thing, but for the OAuth callbacks, which respond with a redirect instead of
  // a JSON body - so the csrfToken does not go here, the frontend asks for it
  // separately at GET /auth/csrf as soon as it lands on /auth/callback.
  async issueSessionAndRedirect(req: Request, res: Response) {
    const user = req.user as User;

    // Account with 2FA: no session cookie yet. The challenge token goes in the URL
    // FRAGMENT (#), which the browser never sends to servers and does not stay in
    // request logs; the frontend asks for the code and completes at /auth/2fa/login.
    if (this.authService.requiresTwoFactor(user)) {
      res.clearCookie(OAUTH_LOGIN_STATE_COOKIE, clearCookieOptions());
      const challenge = this.authService.createTwoFactorChallenge(user);
      return res.redirect(
        `${FRONTEND_URL}/login/2fa#token=${encodeURIComponent(challenge)}`,
      );
    }

    // Return from a "link account" (Google/GitHub/Discord, Calendar) in a browser that
    // already has a session of this user: continues the same device session (just a new
    // JWT), instead of creating another one and leaving the old one orphaned in the
    // device list.
    if (!(await this.continueDeviceSession(user, req, res))) {
      await this.startDeviceSession(user, req, res);
    }
    // We no longer need the anti-CSRF state of the OAuth login after it is consumed -
    // clear it so that it does not linger or get reused. Same attributes it was created
    // with (Secure, Path=/, no Domain): for a __Host- cookie the browser ignores a
    // removal that does not satisfy the prefix.
    res.clearCookie(OAUTH_LOGIN_STATE_COOKIE, clearCookieOptions());

    this.logger.log(`Login (OAuth) - user: id=${user.id}, role=${user.role}`);

    return res.redirect(`${FRONTEND_URL}/auth/callback`);
  }

  // POST /auth/refresh (the origin was already validated in the controller). Swaps
  // the refresh token of the cookie for a new one and issues a new access JWT.
  async refreshSession(
    req: Request,
    res: Response,
  ): Promise<{ csrfToken: string; userId: string }> {
    const cookies = cookiesOf(req);
    // On a rejection the cookies are NOT deleted: if two requests from the same browser
    // collide, the loser's "delete" Set-Cookie could arrive after the winner's new
    // token and delete it. The frontend treats the 401 as session ended and logout
    // cleans everything.
    const rotated = await this.userSessions.rotate(
      cookies[REFRESH_TOKEN_COOKIE],
      clientInfo(req),
    );
    this.setDeviceSessionCookies(res, rotated.user, rotated);

    // Reuses the CSRF token the browser already has (other tabs keep it in memory, see
    // GET /auth/csrf); only creates one if it does not exist.
    const csrfToken = this.reuseOrIssueCsrf(cookies, res);
    return { csrfToken, userId: rotated.user.id };
  }

  // GET /auth/csrf: state of this browser's session. Never throws 401 ("you are not
  // authenticated" is a normal state here, see the controller).
  async resumeSession(req: Request, res: Response): Promise<SessionCsrfState> {
    const cookies = cookiesOf(req);
    const accessToken = cookies[ACCESS_TOKEN_COOKIE];
    const payload = this.authService.verifyAccessTokenCookie(accessToken);

    if (!payload || 'purpose' in payload) {
      // refreshable: the access JWT has only expired (valid signature, with `sid`). The
      // frontend tries POST /auth/refresh only in this case, so that a visitor without a
      // session does not make an extra request on every startup.
      const expired = payload
        ? null
        : this.authService.verifyAccessTokenCookie(accessToken, {
            ignoreExpiration: true,
          });
      return { authenticated: false, refreshable: !!expired?.sid };
    }

    // Signature and validity are not enough: the device session (`sid`) may have been
    // revoked, or tokenVersion bumped, with the JWT still within the 15 minutes
    // (JwtStrategy already refuses it). refreshable: only if the device is still active
    // and only the version is behind (e.g. lost response of an "end other sessions");
    // the refresh decides based on the DB.
    if (payload.sid) {
      const status = await this.authService.getAccessSessionStatus(payload);
      if (status !== 'live') {
        return { authenticated: false, refreshable: status === 'stale' };
      }
    }

    // Old JWT (from before per-device sessions, without `sid`, up to 7 days): gets a
    // session with a refresh token, without a new login. It only happens once per
    // browser (the cookie is swapped for a JWT with `sid`). Can be removed from here 7
    // days after the deploy, when no such tokens are valid anymore.
    if (!payload.sid) {
      const upgraded = await this.upgradeLegacySession(
        payload.sub,
        payload.tv,
        req,
        res,
      );
      if (!upgraded) return { authenticated: false };
    }

    // Reuses the token the browser already has, instead of generating a new one every
    // time. The csrf_token cookie is ONE for all tabs, but each tab keeps its token in
    // memory: if opening a new tab swapped the cookie, the old tabs would be left with
    // a token that no longer matches and all state-changing requests (including the
    // Focus session heartbeat) would give 403. A new token is only born at login or if
    // the cookie does not exist/is malformed.
    const csrfToken = this.reuseOrIssueCsrf(cookies, res);
    // userId: the old tab compares it with the user it shows before repeating a request
    // after a CSRF 403. If another tab signed in with another account, the request is
    // not repeated on that account (F-05). It is the id of the session user
    // themselves, nothing new is exposed.
    return { authenticated: true, csrfToken, userId: payload.sub };
  }

  // Logout: revokes the session of THIS device on the server (does not just delete the
  // browser cookies) and clears the cookies. A failure to revoke only goes to the
  // log: the browser always signs out.
  async endCurrentDevice(req: Request, res: Response): Promise<void> {
    await this.revokeCurrentDevice(cookiesOf(req)[ACCESS_TOKEN_COOKIE]).catch(
      (err) => {
        this.logger.warn(`Could not revoke session on logout: ${String(err)}`);
      },
    );
    this.clearSessionCookies(res);
  }

  /**
   * Global switch keeping this device: bumps tokenVersion, revokes the other
   * sessions and issues a new JWT for the current one. A request with an old JWT
   * (without `sid`) gets a new session with a refresh token here.
   */
  async keepOnlyCurrentDevice(
    user: AuthenticatedUser,
    req: Request,
    res: Response,
    reason: SessionRevokeReason,
  ): Promise<void> {
    const fresh = await this.authService.revokeAllSessions(
      user.id,
      user.sessionId,
      reason,
    );
    if (user.sessionId) {
      res.cookie(
        ACCESS_TOKEN_COOKIE,
        this.authService.issueJwt(fresh, user.sessionId),
        accessTokenCookieOptions(),
      );
      return;
    }
    await this.adoptLegacyDeviceSession(fresh, req, res);
  }

  clearSessionCookies(res: Response): void {
    res.clearCookie(ACCESS_TOKEN_COOKIE, clearCookieOptions());
    res.clearCookie(CSRF_COOKIE, clearCookieOptions());
    res.clearCookie(REFRESH_TOKEN_COOKIE, clearRefreshCookieOptions());
  }

  // true if the request already carries a valid JWT, of the same user and version, of
  // an active device session: issues only a new JWT for it.
  async continueDeviceSession(
    user: User,
    req: Request,
    res: Response,
  ): Promise<boolean> {
    const payload = this.authService.verifyAccessTokenCookie(
      cookiesOf(req)[ACCESS_TOKEN_COOKIE],
    );
    if (
      !payload?.sid ||
      'purpose' in payload ||
      payload.sub !== user.id ||
      !isSessionCurrent(payload.tv, user.tokenVersion) ||
      !(await this.userSessions.isActive(payload.sid, user.id))
    ) {
      return false;
    }
    res.cookie(
      ACCESS_TOKEN_COOKIE,
      this.authService.issueJwt(user, payload.sid),
      accessTokenCookieOptions(),
    );
    return true;
  }

  /**
   * Logout: revokes the device session indicated by the cookie JWT, even if
   * already expired (the signature is verified). An old JWT without `sid` can
   * only be invalidated by tokenVersion (all sessions), as before, and only if
   * still within validity.
   */
  async revokeCurrentDevice(accessToken: string | undefined): Promise<void> {
    const payload = this.authService.verifyAccessTokenCookie(accessToken, {
      ignoreExpiration: true,
    });
    if (!payload || 'purpose' in payload) return;
    if (payload.sid) {
      await this.userSessions.revoke(
        payload.sub,
        payload.sid,
        SessionRevokeReason.LOGOUT,
      );
      return;
    }
    if (this.authService.verifyAccessTokenCookie(accessToken)) {
      await this.authService.revokeAllSessions(payload.sub);
    }
  }

  // See GET /auth/csrf: swaps an old JWT (without `sid`) for a device session. false
  // if the token is no longer valid (old version or deleted account).
  async upgradeLegacySession(
    userId: string,
    tokenVersion: number | undefined,
    req: Request,
    res: Response,
  ): Promise<boolean> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !isSessionCurrent(tokenVersion, user.tokenVersion)) {
      return false;
    }
    await this.adoptLegacyDeviceSession(user, req, res);
    this.logger.log(`Legacy session upgraded - user id=${user.id}`);
    return true;
  }

  // Creates the device session (UserSession) and sets the cookies of the access JWT
  // and of the refresh token. Used by ALL login paths.
  private async startDeviceSession(
    user: User,
    req: Request,
    res: Response,
  ): Promise<string> {
    const session = await this.userSessions.create(user, clientInfo(req));
    this.setDeviceSessionCookies(res, user, session);
    return session.sessionId;
  }

  // Same thing for a browser that was already logged in with an old JWT (without
  // `sid`): gets the device session without the "new device" alert (it is not a new
  // sign-in, see UserSessionsService.adoptLegacy).
  private async adoptLegacyDeviceSession(
    user: User,
    req: Request,
    res: Response,
  ): Promise<void> {
    const session = await this.userSessions.adoptLegacy(user, clientInfo(req));
    this.setDeviceSessionCookies(res, user, session);
  }

  private setDeviceSessionCookies(
    res: Response,
    user: User,
    session: { sessionId: string; refreshToken: string },
  ): void {
    res.cookie(
      ACCESS_TOKEN_COOKIE,
      this.authService.issueJwt(user, session.sessionId),
      accessTokenCookieOptions(),
    );
    res.cookie(
      REFRESH_TOKEN_COOKIE,
      session.refreshToken,
      refreshTokenCookieOptions(),
    );
  }

  // Reuses the CSRF token of the cookie if well formed, otherwise creates one. Always
  // rewrites the cookie: renews the validity (maxAge) of the reused token.
  private reuseOrIssueCsrf(cookies: CookieJar, res: Response): string {
    const existing = cookies[CSRF_COOKIE];
    const csrfToken = isWellFormedCsrfToken(existing)
      ? existing
      : this.authService.generateCsrfToken();
    res.cookie(CSRF_COOKIE, csrfToken, csrfCookieOptions());
    return csrfToken;
  }
}
