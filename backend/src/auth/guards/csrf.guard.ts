import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { ACCESS_TOKEN_COOKIE, CSRF_COOKIE } from '../cookie.config';
import { SKIP_CSRF_KEY } from '../../common/decorators/skip-csrf.decorator';
import { safeEqual } from '../../common/safe-equal.util';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF protection via "double submit cookie": the csrf_token cookie (readable by
 * JS) must match the X-CSRF-Token header the frontend sends on all
 * state-changing requests. An attacker site can make the browser send the cookie
 * automatically, but cannot READ the cookie to copy the value into the header
 * (that would violate the same-origin policy).
 *
 * Only applies when the request is actually using a cookie session (access_token
 * present). Requests authenticated by API key (x-api-key header, used by the
 * agent/scripts, never by a browser) do not go through here: there is no
 * automatic cookie to attack, so there is no CSRF to protect against.
 *
 * Additional exception: routes marked with @SkipCsrf() (see
 * common/decorators/skip-csrf.decorator.ts) - today only TelemetryController.
 * Those routes are deliberately public/stateless; the presence of an
 * access_token cookie in the browser of whoever calls them is incidental (the
 * visitor just happens to be authenticated in another tab), it does not mean the
 * request itself depends on the session.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const skipCsrf = this.reflector.getAllAndOverride<boolean>(SKIP_CSRF_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (skipCsrf) {
      return true;
    }

    const req = context.switchToHttp().getRequest<Request>();

    if (SAFE_METHODS.has(req.method.toUpperCase())) {
      return true;
    }

    const cookies = req.cookies as Record<string, string | undefined>;

    const accessTokenCookie = cookies?.[ACCESS_TOKEN_COOKIE];
    if (!accessTokenCookie) {
      // Not a cookie session (e.g. API key, or not logged in yet) - nothing to validate
      // here.
      return true;
    }

    const cookieCsrf = cookies?.[CSRF_COOKIE];
    const headerCsrf = req.headers['x-csrf-token'];

    if (
      !cookieCsrf ||
      !headerCsrf ||
      typeof headerCsrf !== 'string' ||
      !safeEqual(cookieCsrf, headerCsrf)
    ) {
      throw new ForbiddenException('Invalid or missing CSRF token.');
    }

    return true;
  }
}
