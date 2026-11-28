import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import type { Request } from 'express';
import { JwtPayload } from '../interfaces/jwt-payload.interface';
import { ACCESS_TOKEN_COOKIE } from '../cookie.config';
import { AccountStatusService } from '../../account-status/account-status.service';
import { SessionStateService } from '../../account-status/session-state.service';
import { isSessionCurrent } from '../session-version.util';

// Extracts the JWT from the HttpOnly cookie instead of the Authorization
// header. The token is no longer accessible to JS in the browser, which is the
// whole point of the migration.
function cookieExtractor(req: Request): string | null {
  return (req?.cookies?.[ACCESS_TOKEN_COOKIE] as string | undefined) ?? null;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    private readonly accountStatus: AccountStatusService,
    private readonly sessionState: SessionStateService,
  ) {
    // No fallback to '': signing/verifying with an empty secret would let
    // any attacker forge valid tokens (jwt.sign(payload, '')) if
    // JWT_SECRET were not set in production due to a config mistake.
    // The boot validation in main.ts guarantees we always get here
    // with the variable set; this is the second line of defense.
    const secret = process.env.JWT_SECRET;
    if (!secret) {
      throw new Error('JWT_SECRET is not defined.');
    }

    super({
      jwtFromRequest: ExtractJwt.fromExtractors([cookieExtractor]),
      ignoreExpiration: false,
      secretOrKey: secret,
      // Explicitly restricts the accepted algorithm: defense in
      // depth against "algorithm confusion" attacks (e.g. accepting
      // "alg: none" or swapping an asymmetric scheme for HMAC using the
      // public key as secret).
      algorithms: ['HS256'],
    });
  }

  async validate(payload: JwtPayload) {
    // The "link account" state (10 min) and the appeal token (15 min) are
    // signed with the same JWT_SECRET and carry no `tv`, which counts as
    // version 0. Without this, either of them placed in the cookie would work as
    // a session of an account that never logged out. Session tokens never
    // have `purpose`.
    if ('purpose' in payload) {
      throw new UnauthorizedException('Session expired. Please log in again.');
    }

    // Immediate effect of a ban/suspend even with a still valid JWT.
    // Without this, the account kept working until the token expired (15
    // min, and the refresh renews it, see UserSessionsService). Queries an
    // in-memory cache (see AccountStatusService), not the DB: this runs
    // on ALL authenticated requests.
    const { blocked, code, message } = this.accountStatus.isBlocked(
      payload.sub,
    );
    if (blocked) {
      throw new UnauthorizedException({ code, message });
    }

    // The role and session version come from the DB (via a 30s cache), NOT from
    // the JWT: a demotion takes effect on the next request, and a logout or
    // password change invalidates the tokens issued before (a stolen cookie
    // stops being valid). Before, the role travelled in the token and was valid
    // until it expired (7 days).
    const state = await this.sessionState.get(payload.sub);
    if (!state || !isSessionCurrent(payload.tv, state.tokenVersion)) {
      throw new UnauthorizedException('Session expired. Please log in again.');
    }

    // Revoked device session (another device clicked "Sign
    // out", logout, refresh token reuse): the access JWT stops being valid
    // right away, without waiting for the 15 minute validity.
    if (
      payload.sid &&
      !(await this.sessionState.isDeviceSessionActive(payload.sid, payload.sub))
    ) {
      throw new UnauthorizedException('Session expired. Please log in again.');
    }

    // becomes available as req.user on any route protected by JwtAuthGuard
    return {
      id: payload.sub,
      email: payload.email,
      role: state.role,
      sessionId: payload.sid,
    };
  }
}
