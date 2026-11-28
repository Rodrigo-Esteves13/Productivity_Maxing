import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import type { Request } from 'express';
import { BannedIpsService } from '../../banned-ips/banned-ips.service';

// Health check can never be blocked by a ban: an uptime monitor
// does not have a guaranteed fixed IP on all providers, and even if it did,
// blocking the health check would turn "ban an attacker" into "Render
// thinks the service went down". Same exception MaintenanceGuard already
// has.
const ALWAYS_ALLOWED_PATHS = new Set([
  '/health',
  '/health/live',
  '/health/ready',
]);

/**
 * First global guard (see app.module.ts, registered even before
 * MaintenanceGuard): a banned IP must never spend processing time or see
 * anything of the API, not even a maintenance 503. The check itself
 * (BannedIpsService.isBanned) is O(1) in memory, it does not hit the
 * database on every request.
 */
@Injectable()
export class BannedIpGuard implements CanActivate {
  constructor(private readonly bannedIpsService: BannedIpsService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (ALWAYS_ALLOWED_PATHS.has(req.path)) return true;

    // req.ip is only the real client IP (not the Render proxy one) with
    // app.set('trust proxy', ...) active, already configured in main.ts for the
    // same reason as LoggingThrottlerGuard. Express types req.ip as
    // optional (rare socket resolution failure); in that case there is no IP
    // at all to compare against the banned cache, so we do not
    // block (fail-open here, never fail-closed in a global guard).
    if (req.ip && this.bannedIpsService.isBanned(req.ip)) {
      throw new ForbiddenException('Access denied.');
    }

    return true;
  }
}
