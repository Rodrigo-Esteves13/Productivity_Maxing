import { ExecutionContext, Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Provider } from '@prisma/client';
import { Request } from 'express';
import { AuthService } from '../auth.service';
import { buildLinkAuthenticateOptions } from './oauth-guard.helpers';
import { GOOGLE_CALENDAR_APP_SCOPE } from '../google-oauth.constants';

// Same as GoogleLinkGuard, but also requests the Calendar scope
// (calendar.app.created: the app creates its own secondary calendar and only
// manages events inside it, never touching the primary calendar or the user's
// events). It is deliberately kept separate from the normal GoogleLinkGuard
// (email/profile): linking an account and authorizing the Calendar are distinct
// actions in the UI (Phase 4 / issue #34), and we keep the generic link with only
// email/profile for those who only want SSO.
@Injectable()
export class GoogleCalendarLinkGuard extends AuthGuard('google') {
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
        ['email', 'profile', GOOGLE_CALENDAR_APP_SCOPE],
      ),
      // accessType: offline is required for us to receive a refresh_token (without it we
      // only have ~1h of access and can never renew again). prompt: consent forces
      // Google to always show the permissions screen, even if the person already has a
      // Google Identity (email/profile) linked from before - it is what guarantees the
      // new refresh_token with the extra scope, instead of silently reusing a session
      // without explicit consent for the Calendar.
      accessType: 'offline',
      prompt: 'consent',
    };
  }
}
