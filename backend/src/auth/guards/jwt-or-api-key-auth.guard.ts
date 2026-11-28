import { type ExecutionContext, Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { guardApiKeyFailures } from '../api-key-failure.tracker';

// Accepts EITHER of the two: a normal JWT session (cookie, used by the frontend)
// OR a valid API key (used by external scripts). Passport tries the strategies in
// array order and passes as soon as one validates - so the AuthenticatedUser
// injected by @CurrentUser() always has the same shape (id/email/role), wherever
// it comes from.
//
// Using this instead of JwtAuthGuard alone is what was missing for tasks to be
// scriptable with a personal API key (see /auth/api-keys).
@Injectable()
export class JwtOrApiKeyAuthGuard extends AuthGuard(['jwt', 'api-key']) {
  // API key failures count per IP (api-key-failure.tracker.ts): past the ceiling,
  // 429 before the scrypt.
  canActivate(context: ExecutionContext): Promise<boolean> {
    return guardApiKeyFailures(
      context,
      async () => (await super.canActivate(context)) as boolean,
    );
  }
}
