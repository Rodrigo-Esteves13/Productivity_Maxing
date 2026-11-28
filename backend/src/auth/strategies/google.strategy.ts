import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy, VerifyCallback, Profile } from 'passport-google-oauth20';
import { Request } from 'express';
import { Provider, User } from '@prisma/client';
import { AuthService } from '../auth.service';
import {
  ACCESS_TOKEN_COOKIE,
  OAUTH_LOGIN_STATE_COOKIE,
} from '../cookie.config';
import { isValidLoginState } from '../guards/oauth-guard.helpers';
import { GOOGLE_TOKENINFO_URL } from '../google-oauth.constants';
import { OAUTH_HTTP_TIMEOUT_MS } from '../../common/http-resilience.constants';

@Injectable()
export class GoogleStrategy extends PassportStrategy(Strategy, 'google') {
  private readonly logger = new Logger(GoogleStrategy.name);

  constructor(private authService: AuthService) {
    super({
      clientID: process.env.GOOGLE_CLIENT_ID as string,
      // GOOGLE_CLIENT_ID/_SECRET/_CALLBACK_URL are enforced at boot by
      // assertRequiredEnvVars() in main.ts - no silent '' fallback here.
      clientSecret: process.env.GOOGLE_CLIENT_SECRET as string,
      callbackURL: process.env.GOOGLE_CALLBACK_URL as string,
      // v1.0: only non-sensitive scopes (email/profile), so that login with
      // Google does not trigger the "unverified app" screen or consume the
      // 100 new users limit while we are not verified.
      // The Calendar scope comes back here when the sync (Phase 4 / v1.1)
      // is ready. At that point the project also has to be submitted for
      // Google verification ("sensitive" scope, without CASA/security
      // assessment, because it is not restricted).
      scope: ['email', 'profile'],
      passReqToCallback: true,
    });
  }

  async validate(
    req: Request,
    accessToken: string,
    refreshToken: string,
    profile: Profile,
    done: VerifyCallback,
  ) {
    try {
      const emailObj = profile.emails?.[0];
      const email = emailObj?.value ?? `${profile.id}@gmail.com`;
      const state = req.query.state as string | undefined;

      const isVerified =
        (emailObj as { verified?: boolean } | undefined)?.verified === true;

      // Scope actually granted by Google in this consent (may be smaller
      // than requested, if the person unchecks something on the consent
      // screen). Stored on the Identity so that CalendarService knows,
      // without calling Google, whether this account already has Calendar access.
      //
      // NOTE: @nestjs/passport wraps validate() with ...params (rest
      // parameter), which makes _verify.length 0, so
      // passport-oauth2 never enters the arity 6 branch (which would inject the
      // token exchange `params` as the 4th argument) and always calls this
      // function with 5 arguments. Relying on that 4th argument made the real
      // profile land in the `params` parameter, the real done land in the
      // `profile` parameter, and the declared `done` end up undefined -> chain of errors.
      // So the scope has to be requested separately, from the tokeninfo endpoint,
      // using the accessToken that we already receive reliably.
      const scope = await this.fetchGrantedScope(accessToken);
      const photo = profile.photos?.[0]?.value;

      const data = {
        provider: Provider.GOOGLE,
        providerAccountId: profile.id,
        email,
        name: profile.displayName,
        accessToken,
        refreshToken,
        emailVerified: isVerified,
        scope,
        photo,
      };

      let user: User | undefined;

      if (state) {
        // Split into two steps on purpose: only fall back to the login flow
        // if the `state` is really not a valid link state (e.g.
        // expired, or it is the normal login state). Before, a real error
        // inside linkIdentity() (e.g. DB failure) also landed in this
        // catch and then tried assertLoginState(), which always fails
        // here (there is no login state cookie in this flow), masking
        // the true error behind an "Invalid or missing OAuth state"
        // with nothing in the terminal pointing to the real cause.
        let linkUserId: string | undefined;
        try {
          linkUserId = await this.authService.consumeLinkState(
            state,
            Provider.GOOGLE,
            (req.cookies as Record<string, string | undefined>)?.[
              ACCESS_TOKEN_COOKIE
            ],
          );
        } catch {
          linkUserId = undefined;
        }

        if (linkUserId) {
          user = await this.authService.linkIdentity(linkUserId, data);
        } else {
          this.assertLoginState(req, state);
          user = await this.authService.resolveIdentity(data);
        }
      } else {
        this.assertLoginState(req, state);
        user = await this.authService.resolveIdentity(data);
      }

      done(null, user);
    } catch (err) {
      // Explicit log here: done(err) always returns a generic "Internal server
      // error" to the browser (it is not an HttpException), so without
      // this the real cause never showed up anywhere, not even in the terminal.
      this.logger.error(
        `Google OAuth callback failed: ${(err as Error).message}`,
      );
      done(err as Error, undefined);
    }
  }

  /**
   * Queries the Google tokeninfo endpoint with the received accessToken to
   * know exactly which scope was granted in this consent. It must never
   * break the login/link by itself: if the call fails, we carry on without a
   * scope (CalendarService treats an undefined scope as "no Calendar
   * access", which is the safe default behavior).
   */
  private async fetchGrantedScope(
    accessToken: string,
  ): Promise<string | undefined> {
    try {
      // POST with the token in the body: it never goes into URLs or proxy logs.
      const res = await fetch(GOOGLE_TOKENINFO_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ access_token: accessToken }),
        signal: AbortSignal.timeout(OAUTH_HTTP_TIMEOUT_MS),
      });
      if (!res.ok) {
        this.logger.warn(
          `tokeninfo returned ${res.status} while checking the granted scope`,
        );
        return undefined;
      }
      const data = (await res.json()) as { scope?: string };
      return data.scope;
    } catch (err) {
      this.logger.warn(
        `Failed to query tokeninfo to get the scope: ${(err as Error).message}`,
      );
      return undefined;
    }
  }

  private assertLoginState(req: Request, state: string | undefined): void {
    const cookies = req.cookies as Record<string, string | undefined>;
    const expected = cookies?.[OAUTH_LOGIN_STATE_COOKIE];
    // Constant-time comparison. See isValidLoginState() in
    // oauth-guard.helpers.ts.
    if (!isValidLoginState(expected, state)) {
      throw new UnauthorizedException('Invalid or missing OAuth state.');
    }
  }
}
