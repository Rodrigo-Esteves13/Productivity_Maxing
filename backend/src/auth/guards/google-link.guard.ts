import { ExecutionContext, Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Provider } from '@prisma/client';
import { Request } from 'express';
import { AuthService } from '../auth.service';
import { buildLinkAuthenticateOptions } from './oauth-guard.helpers';

// Applied after JwtAuthGuard on the /auth/google/link route, so req.user already
// exists (from the JWT) when getAuthenticateOptions runs.
// See oauth-guard.helpers.ts for the logic shared with the other *LinkGuard.
@Injectable()
export class GoogleLinkGuard extends AuthGuard('google') {
  constructor(private authService: AuthService) {
    super();
  }

  getAuthenticateOptions(context: ExecutionContext) {
    const request = context
      .switchToHttp()
      .getRequest<Request & { user: { id: string } }>();

    return {
      ...buildLinkAuthenticateOptions(
        this.authService,
        request,
        Provider.GOOGLE,
        ['email', 'profile'],
      ),
      // v1.0: same scope as login (email/profile), the Calendar scope comes back here
      // when the sync (Phase 4 / v1.1) is ready. Keeping the Calendar only here and not
      // on login had already been partially fixed; Google evaluates the OAuth project as
      // a whole, so requesting the "sensitive" scope here still risks the same
      // unverified app screen / 100 user limit that was meant to be avoided by removing
      // it from login.
      accessType: 'offline',
      prompt: 'consent',
    };
  }
}
