import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import type { Request } from 'express';
import {
  JwtPayload,
  AppealTokenPayload,
} from '../interfaces/jwt-payload.interface';
import { ACCESS_TOKEN_COOKIE } from '../cookie.config';
import { SessionStateService } from '../../account-status/session-state.service';
import { isSessionCurrent } from '../session-version.util';

function isAppealToken(
  payload: JwtPayload | AppealTokenPayload,
): payload is AppealTokenPayload {
  return 'purpose' in payload && payload.purpose === 'appeal';
}

function cookieExtractor(req: Request): string | null {
  return (req?.cookies?.[ACCESS_TOKEN_COOKIE] as string | undefined) ?? null;
}

/**
 * JwtStrategy variant that NEVER rejects a SUSPENDED/BANNED account, on
 * purpose, only for the two endpoints that a blocked account still has to be
 * able to call: GET /account-status/me (to learn why it is blocked) and
 * POST /appeals (to appeal). See JwtBlockedAwareGuard. NEVER use this
 * strategy/guard on any other route, that would reopen exactly what
 * JwtStrategy.validate() exists to prevent (immediate effect of a
 * ban/suspend).
 *
 * It still validates the JWT signature/expiry/algorithm the same way as
 * JwtStrategy. The only difference is not consulting AccountStatusService.
 * It accepts the token in TWO ways, unlike JwtStrategy (cookie only):
 *   1. The normal session cookie (ACCESS_TOKEN_COOKIE): case of an account
 *      blocked IN THE MIDDLE of an already authenticated session.
 *   2. An "Authorization: Bearer <appealToken>": case of an account blocked
 *      AT LOGIN ITSELF (a cookie never comes to exist, see
 *      AuthService.accountBlockedResponse). This token is short lived
 *      (15 min) and has "purpose: 'appeal'". It is never accepted by the
 *      normal JwtStrategy (that one only reads the cookie, never this header).
 * In either case the payload already has sub/email/role, so validate()
 * treats them the same way.
 */
@Injectable()
export class JwtBlockedAwareStrategy extends PassportStrategy(
  Strategy,
  'jwt-blocked-aware',
) {
  constructor(private readonly sessionState: SessionStateService) {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
      throw new Error('JWT_SECRET is not defined.');
    }

    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        cookieExtractor,
        ExtractJwt.fromAuthHeaderAsBearerToken(),
      ]),
      ignoreExpiration: false,
      secretOrKey: secret,
      algorithms: ['HS256'],
    });
  }

  async validate(payload: JwtPayload | AppealTokenPayload) {
    // The appeal token (15 min, only for whoever was blocked at login itself)
    // has no session version: it passes as before.
    if (isAppealToken(payload)) {
      return { id: payload.sub, email: payload.email, role: payload.role };
    }
    // Any other token with `purpose` (e.g. the "link account" state) is never a session.
    if ('purpose' in payload) {
      throw new UnauthorizedException('Session expired. Please log in again.');
    }

    // But a revoked SESSION token (logout, password change) cannot keep
    // opening these two routes. Ban/suspend is NOT checked here
    // (that is the point of the strategy), only the session version.
    const state = await this.sessionState.get(payload.sub);
    if (!state || !isSessionCurrent(payload.tv, state.tokenVersion)) {
      throw new UnauthorizedException('Session expired. Please log in again.');
    }
    // Same for a revoked device session (see JwtStrategy).
    if (
      payload.sid &&
      !(await this.sessionState.isDeviceSessionActive(payload.sid, payload.sub))
    ) {
      throw new UnauthorizedException('Session expired. Please log in again.');
    }
    return {
      id: payload.sub,
      email: payload.email,
      role: state.role,
      sessionId: payload.sid,
    };
  }
}
