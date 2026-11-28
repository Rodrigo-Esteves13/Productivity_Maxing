import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy, Profile } from 'passport-github2';
import { Request } from 'express';
import { Provider, User } from '@prisma/client';
import { AuthService } from '../auth.service';
import {
  ACCESS_TOKEN_COOKIE,
  OAUTH_LOGIN_STATE_COOKIE,
} from '../cookie.config';
import { isValidLoginState } from '../guards/oauth-guard.helpers';
import { OAUTH_HTTP_TIMEOUT_MS } from '../../common/http-resilience.constants';

@Injectable()
export class GithubStrategy extends PassportStrategy(Strategy, 'github') {
  constructor(private authService: AuthService) {
    super({
      clientID: process.env.GITHUB_CLIENT_ID as string,
      // GITHUB_CLIENT_ID/_SECRET/_CALLBACK_URL are enforced at boot by
      // assertRequiredEnvVars() in main.ts - no silent '' fallback here.
      clientSecret: process.env.GITHUB_CLIENT_SECRET as string,
      callbackURL: process.env.GITHUB_CALLBACK_URL as string,
      scope: ['user:email'],
      passReqToCallback: true,
    });
  }

  async validate(
    req: Request,
    accessToken: string,
    refreshToken: string,
    profile: Profile,
    done: (err: Error | null, user?: User) => void,
  ) {
    try {
      // FIX: passport-github2 never fills `verified`/`primary` in
      // profile.emails (it only has `{ value, type }`, from the /user endpoint,
      // not from /user/emails). This meant that isVerified was ALWAYS
      // false, never matching reality, so any GitHub account with an email
      // already registered on another provider always fell into the
      // ConflictException, even when the email is in fact verified on
      // GitHub. The correct way is to ask the GitHub API directly.
      const primaryEmail = await this.fetchPrimaryEmail(accessToken);
      const email =
        primaryEmail?.email ??
        profile.emails?.[0]?.value ??
        `${profile.username}@github.com`;
      const isVerified = primaryEmail?.verified === true;

      const state = req.query.state as string | undefined;
      const githubProfile = profile as Profile & {
        _json?: { avatar_url?: string };
      };
      const photo =
        profile.photos?.[0]?.value ?? githubProfile._json?.avatar_url;

      const data = {
        provider: Provider.GITHUB,
        providerAccountId: profile.id,
        email,
        name: profile.displayName || profile.username,
        accessToken,
        refreshToken,
        emailVerified: isVerified,
        photo,
      };

      let user: User | undefined;
      if (state) {
        try {
          const userId = await this.authService.consumeLinkState(
            state,
            Provider.GITHUB,
            (req.cookies as Record<string, string | undefined>)?.[
              ACCESS_TOKEN_COOKIE
            ],
          );
          user = await this.authService.linkIdentity(userId, data);
        } catch {
          this.assertLoginState(req, state);
          user = await this.authService.resolveIdentity(data);
        }
      } else {
        this.assertLoginState(req, state);
        user = await this.authService.resolveIdentity(data);
      }
      done(null, user);
    } catch (err) {
      done(err as Error, undefined);
    }
  }

  /**
   * Fetches the real primary email from the GitHub API, with the correct
   * `verified` field. Only this way can we trust (or not) this email for
   * auto-merge purposes in resolveIdentity(). Requires the `user:email`
   * scope, which we already request in the constructor.
   */
  private async fetchPrimaryEmail(
    accessToken: string,
  ): Promise<{ email: string; verified: boolean } | null> {
    try {
      const res = await fetch('https://api.github.com/user/emails', {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'User-Agent': 'Productivity-Maxing',
          Accept: 'application/vnd.github+json',
        },
        signal: AbortSignal.timeout(OAUTH_HTTP_TIMEOUT_MS),
      });

      if (!res.ok) return null;

      const emails = (await res.json()) as Array<{
        email: string;
        primary: boolean;
        verified: boolean;
      }>;

      const primary = emails.find((e) => e.primary) ?? emails[0];
      return primary
        ? { email: primary.email, verified: primary.verified }
        : null;
    } catch {
      // If the GitHub API fails or the rate limit triggers, we carry on
      // without a verified email: fail to the safe side (never
      // auto-merge), not to the unsafe side.
      return null;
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
