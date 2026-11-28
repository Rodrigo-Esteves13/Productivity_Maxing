import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import { OAuthAccountConflictException } from '../exceptions/oauth-account-conflict.exception';
import { getFrontendUrl } from '../../config/app.config';

const FRONTEND_URL = getFrontendUrl();

// Same code that AccountGuardService returns to a banned/suspended account.
const ACCOUNT_BLOCKED_CODE = 'ACCOUNT_BLOCKED';

// Appeal token of a blocked account, if that is the error.
function blockedAppealToken(exception: unknown): string | null {
  if (!(exception instanceof HttpException)) return null;
  const body = exception.getResponse();
  if (typeof body !== 'object' || body === null) return null;
  const { code, appealToken } = body as Record<string, unknown>;
  return code === ACCOUNT_BLOCKED_CODE && typeof appealToken === 'string'
    ? appealToken
    : null;
}

/**
 * Without this filter, any exception thrown inside a Passport strategy (during
 * /auth/google|github|discord/callback) bubbles up through the AuthGuard and
 * NestJS returns the raw exception JSON directly on the page - because this
 * route is a normal browser GET navigation (the user was redirected here by
 * Google/GitHub/Discord), not a fetch/XHR request that the frontend can catch
 * and handle.
 *
 * @Catch() without arguments catches ANY exception on these routes (not only
 * OAuthAccountConflictException) - before, only the conflict had nice handling
 * and any other error (e.g. a real DB failure during an account link) ended in
 * a generic, silent 500, without even showing in the terminal. Now: the
 * conflict still gives the specific message; anything else is logged to the
 * terminal (Logger) and redirects with a generic error, so that AuthCallback.tsx
 * shows something instead of the raw JSON.
 */
@Catch()
export class OAuthConflictRedirectFilter implements ExceptionFilter {
  private readonly logger = new Logger(OAuthConflictRedirectFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();

    if (exception instanceof OAuthAccountConflictException) {
      // The email goes in the fragment (#): it does not stay in history, access logs or
      // the Referer (S-35).
      const fragment = new URLSearchParams({ email: exception.conflictEmail });
      response.redirect(
        `${FRONTEND_URL}/auth/callback?error=account_conflict#${fragment.toString()}`,
      );
      return;
    }

    // Banned/suspended account (E-06): the same block screen + appeal as password
    // login, instead of a "something went wrong". The token goes in the fragment (#),
    // which the browser never sends to any server and does not stay in access logs.
    const appealToken = blockedAppealToken(exception);
    if (appealToken) {
      const fragment = new URLSearchParams({ appeal: appealToken });
      response.redirect(
        `${FRONTEND_URL}/auth/callback?error=account_blocked#${fragment.toString()}`,
      );
      return;
    }

    // Anything else (DB failure, network error talking to the provider, genuine bug) -
    // stays in the terminal with the full stack trace so it can be diagnosed, and the
    // browser only sees a clean redirect.
    this.logger.error(
      'Unhandled error in an OAuth callback',
      exception as Error,
    );
    response.redirect(`${FRONTEND_URL}/auth/callback?error=oauth_failed`);
  }
}
