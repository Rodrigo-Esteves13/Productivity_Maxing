import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomBytes } from 'crypto';
import { Provider, SessionRevokeReason, User } from '@prisma/client';
import { SessionStateService } from '../../account-status/session-state.service';
import {
  JwtPayload,
  LinkStatePayload,
} from '../interfaces/jwt-payload.interface';
import { PrismaService } from '../../prisma/prisma.service';
import { ACCESS_TOKEN_TTL_SECONDS } from '../session.constants';
import { isSessionCurrent } from '../session-version.util';
import { UserSessionsService } from './user-sessions.service';

export type AccessSessionStatus = 'live' | 'stale' | 'revoked';

// Everything about issuing/verifying tokens: session JWT, CSRF token and the signed
// state of the "link account" flow.
@Injectable()
export class SessionTokenService {
  constructor(
    private jwtService: JwtService,
    private sessionState: SessionStateService,
    private userSessions: UserSessionsService,
    private prisma: PrismaService,
  ) {}

  /**
   * Verifies a JWT coming from the session cookie without throwing - used by
   * GET /auth/csrf, which needs to answer 200 both for "you are authenticated"
   * and for "you are not", instead of giving 401 (that makes DevTools show a red
   * error every time the app starts without a session, which is a normal state,
   * not an error).
   *
   * ignoreExpiration: only for logout, which needs to know WHICH session to end
   * even with the access JWT (15 min) already expired. The signature is still
   * verified.
   */
  verifyAccessTokenCookie(
    token: string | undefined,
    options: { ignoreExpiration?: boolean } = {},
  ): JwtPayload | null {
    if (!token) return null;
    try {
      return this.jwtService.verify<JwtPayload>(token, {
        ignoreExpiration: options.ignoreExpiration ?? false,
      });
    } catch {
      return null;
    }
  }

  /** Short access JWT, bound to the device session `sessionId`. */
  issueJwt(user: User, sessionId: string): string {
    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      tv: user.tokenVersion,
      sid: sessionId,
    };
    return this.jwtService.sign(payload, {
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    });
  }

  /**
   * Global switch: bumps tokenVersion (all JWTs issued before stop being valid)
   * and revokes the device sessions, except `keepSessionId` (that of the current
   * request, which continues with the new version). Returns the updated user so
   * that a new token can be issued.
   */
  async revokeAllSessions(
    userId: string,
    keepSessionId?: string,
    reason: SessionRevokeReason = SessionRevokeReason.GLOBAL_SIGNOUT,
  ): Promise<User> {
    // A single transaction: with the three writes separate, a refresh of the device to
    // keep that fell between the tokenVersion bump and confirmTokenVersion saw the
    // session version outdated and revoked that very device. This way the refresh sees
    // everything before or everything after.
    const fresh = await this.prisma.$transaction(async (tx) => {
      const updated = await this.sessionState.bumpTokenVersion(userId, tx);
      await this.userSessions.revokeAllExcept(
        userId,
        reason,
        keepSessionId,
        new Date(),
        tx,
      );
      if (keepSessionId) {
        await this.userSessions.confirmTokenVersion(
          userId,
          keepSessionId,
          updated.tokenVersion,
          tx,
        );
      }
      return updated;
    });
    // After the commit: the invalidations done inside the transaction ran before it,
    // and a request in the meantime could have cached the old version or a still active
    // session again.
    this.sessionState.invalidate(userId);
    this.sessionState.invalidateDeviceSessionsOfUser(userId);
    return fresh;
  }

  /**
   * Real state of the session of an already verified access JWT (signature and
   * validity), with the same rules as JwtStrategy: 'revoked' if the account no
   * longer exists or the device session (`sid`) was revoked/expired; 'stale' if
   * tokenVersion is no longer current (password change, "sign out everywhere");
   * 'live' otherwise. An old JWT without `sid` is valid by version only, as in
   * JwtStrategy.
   */
  async getAccessSessionStatus(
    payload: JwtPayload,
  ): Promise<AccessSessionStatus> {
    const state = await this.sessionState.get(payload.sub);
    if (!state) return 'revoked';
    if (
      payload.sid &&
      !(await this.sessionState.isDeviceSessionActive(payload.sid, payload.sub))
    ) {
      return 'revoked';
    }
    return isSessionCurrent(payload.tv, state.tokenVersion) ? 'live' : 'stale';
  }

  /**
   * Random token for the "double submit cookie" pattern of CsrfGuard. It does
   * not need to be signed or verifiable - it only needs to be unpredictable and
   * to match between the cookie and the header on the same request.
   */
  generateCsrfToken(): string {
    return randomBytes(32).toString('hex');
  }

  /**
   * Signed, short-lived state, sent to the OAuth provider in the "link account"
   * flow. Acts as CSRF protection: only someone holding a valid JWT from the
   * backend itself can generate a state accepted on the callback, and the state
   * expires in 10 minutes.
   */
  createLinkState(userId: string, provider: Provider): string {
    const payload: LinkStatePayload = {
      sub: userId,
      purpose: 'link',
      provider,
    };
    return this.jwtService.sign(payload, { expiresIn: '10m' });
  }

  /**
   * Validates the state AND that the browser coming back from the provider has
   * the session of the same user who generated it. Without the second part, the
   * state alone was transferable: whoever generated a state for THEIR OWN
   * account could send the authorization URL to another person, and that
   * person's Google/GitHub/Discord account (including the Calendar token) would
   * be linked to the sender's account (CSRF in "link account", RFC 6749 10.12).
   * The session cookie is SameSite Lax, so it arrives on this top-level GET
   * redirect coming from the provider.
   *
   * The session has to be alive, not just well signed: a JWT still within the 15
   * minutes but from a revoked device (`sid`) or from before a "sign out
   * everywhere" (`tv`) does not link accounts.
   */
  async consumeLinkState(
    state: string,
    provider: Provider,
    sessionCookie: string | undefined,
  ): Promise<string> {
    try {
      const payload = this.jwtService.verify<LinkStatePayload>(state);
      if (payload.purpose !== 'link' || payload.provider !== provider) {
        throw new UnauthorizedException(
          'Invalid OAuth state for this provider.',
        );
      }
      const session = this.verifyAccessTokenCookie(sessionCookie);
      if (
        !session ||
        'purpose' in session ||
        session.sub !== payload.sub ||
        (await this.getAccessSessionStatus(session)) !== 'live'
      ) {
        throw new UnauthorizedException(
          'Start the link from your own signed-in session.',
        );
      }
      return payload.sub;
    } catch {
      throw new UnauthorizedException('Invalid or expired OAuth state.');
    }
  }
}
