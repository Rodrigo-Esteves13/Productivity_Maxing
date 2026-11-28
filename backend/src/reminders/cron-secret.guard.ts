import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { safeEqual } from '../common/safe-equal.util';
import { CRON_SECRET_HEADER } from './reminders.constants';

/**
 * Protects the routes called by the external cron. Without CRON_SECRET configured the
 * route "does not exist" (404); with a wrong or missing secret, 401. Constant
 * time comparison.
 */
@Injectable()
export class CronSecretGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const expected = process.env.CRON_SECRET;
    if (!expected) throw new NotFoundException();
    const request = context.switchToHttp().getRequest<Request>();
    const given = request.headers[CRON_SECRET_HEADER];
    if (typeof given !== 'string' || !safeEqual(given, expected)) {
      throw new UnauthorizedException();
    }
    return true;
  }
}
