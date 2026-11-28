import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import type { Request } from 'express';
import { Observable } from 'rxjs';
import type { AuthenticatedUser } from '../../auth/interfaces/authenticated-user.interface';
import { redactSecretPath } from '../redact-secret-path.util';

/**
 * Global interceptor: for each HTTP request, writes to the backend terminal
 * who made it (if authenticated) and what was requested.
 *
 * Runs AFTER the Guards (Nest order: middleware -> guards ->
 * interceptors), so req.user is already filled at that point on routes
 * protected by JwtAuthGuard. On public routes (login, register, OAuth
 * callbacks before authenticating), req.user does not exist yet. It is logged
 * as "anónimo", which is also useful to see access attempts without a
 * session.
 *
 * The log carries only id and role (never the email) and the path without
 * query string.
 *
 * This is only dev/terminal visibility, not a persistent audit system: we
 * have no storage or log rotation guarantees here.
 *
 * Excludes /health: it is the frontend itself doing a periodic self-ping (the
 * "All systems operational" indicator), not a user action. Logging it would
 * only flood the terminal every few seconds without saying anything useful.
 */
// No query string: it may carry searched content (q=...) or tokens.
function pathWithoutQuery(url: string): string {
  const queryStart = url.indexOf('?');
  return queryStart === -1 ? url : url.slice(0, queryStart);
}

@Injectable()
export class RequestUserLoggerInterceptor implements NestInterceptor {
  private readonly logger = new Logger('RequestLog');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<Request>();

    if (req.originalUrl.startsWith('/health')) {
      return next.handle();
    }

    const user = req.user as AuthenticatedUser | undefined;

    const who = user ? `id=${user.id}, role=${user.role}` : 'anonymous';

    this.logger.log(
      `${req.method} ${redactSecretPath(pathWithoutQuery(req.originalUrl))} - user: ${who}`,
    );

    return next.handle();
  }
}
