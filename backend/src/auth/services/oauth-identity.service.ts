import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { randomBytes, randomUUID } from 'crypto';
import { Provider, User } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  decryptTokenNullable,
  encryptToken,
  encryptTokenNullable,
} from '../../crypto/token-cipher';
import { SessionStateService } from '../../account-status/session-state.service';
import { OAuthAccountConflictException } from '../exceptions/oauth-account-conflict.exception';
import { GOOGLE_REVOKE_URL } from '../google-oauth.constants';
import { OAUTH_HTTP_TIMEOUT_MS } from '../../common/http-resilience.constants';
import { neutralizePreexistingCredential } from '../oauth-merge.policy';
import {
  shouldSyncProviderAvatar,
  trustedProviderAvatar,
} from '../provider-avatar.util';
import { AccountGuardService } from './account-guard.service';
import { emailEquals, normalizeEmail } from '../email.util';
import type { OAuthProfileData } from './oauth-profile.interface';
import { SupabaseClientsService } from './supabase-clients.service';
import { isUniqueViolation } from '../../common/prisma-errors';

// Login/signup and "link account" via OAuth (Google, GitHub, Discord), and the
// management of the OAuth tokens stored (encrypted) in Identity.
@Injectable()
export class OAuthIdentityService {
  private readonly logger = new Logger(OAuthIdentityService.name);

  constructor(
    private prisma: PrismaService,
    private clients: SupabaseClientsService,
    private sessionState: SessionStateService,
    private accountGuard: AccountGuardService,
  ) {}

  /**
   * Normal login/signup flow via OAuth.
   * Resolution order: existing Identity -> User by email (ONLY if
   * emailVerified) -> create a new User.
   *
   * SECURITY FIX: before, any email coming from the provider triggered an
   * automatic merge with an existing User, even without confirmation that the
   * provider validated ownership of that email. An attacker with an OAuth
   * account whose (unverified) email matched a victim's could thereby become
   * the "owner" of their account. Now we only merge if the provider explicitly
   * confirms `emailVerified === true` (never happens for Discord, which does
   * not expose that field) - otherwise we always create a new User, and the
   * person can link the accounts later through the explicit "Link account" flow
   * (linkIdentity), which requires already being authenticated.
   */
  async resolveIdentity(profile: OAuthProfileData): Promise<User> {
    // E-01: the same email in a different case does not create a second account.
    const data = { ...profile, email: normalizeEmail(profile.email) };
    const existingIdentity = await this.prisma.identity.findUnique({
      where: {
        provider_providerAccountId: {
          provider: data.provider,
          providerAccountId: data.providerAccountId,
        },
      },
      include: { user: true },
    });

    if (existingIdentity) {
      await this.prisma.identity.update({
        where: { id: existingIdentity.id },
        data: {
          // SECURITY FIX: accessToken/refreshToken always go through encryptToken() before
          // touching the DB - a direct dump of the Supabase Postgres (backup, misconfigured
          // RLS, etc.) no longer exposes the OAuth tokens in plain text, only the encrypted
          // value. Keeps the same behaviour as before when the provider does not send a new
          // accessToken (undefined -> leaves the stored value untouched, instead of deleting
          // it).
          accessToken: data.accessToken
            ? encryptToken(data.accessToken)
            : existingIdentity.accessToken,
          // Google only sends refresh_token on the first consent; do not overwrite with undefined
          refreshToken: data.refreshToken
            ? encryptToken(data.refreshToken)
            : existingIdentity.refreshToken,
          // Never overwrite with undefined - if this consent did not bring a new scope (or
          // the provider does not expose scope), keep what was already stored.
          scope: data.scope ?? existingIdentity.scope,
        },
      });

      // Avatar: fills it if the user has none yet, and follows a photo change on the
      // SAME provider (you changed your Google photo -> it changes here on the next
      // login). Never overwrites a manually uploaded photo (uploadAvatar in
      // auth.service.ts) or that of another provider; only accepts https URLs from
      // known provider hosts.
      this.accountGuard.assertAccountIsUsable(existingIdentity.user);

      if (
        shouldSyncProviderAvatar(existingIdentity.user.avatarUrl, data.photo)
      ) {
        return this.prisma.user.update({
          where: { id: existingIdentity.user.id },
          data: { avatarUrl: data.photo },
        });
      }

      return existingIdentity.user;
    }

    let user = data.emailVerified
      ? await this.prisma.user.findFirst({
          where: { email: emailEquals(data.email) },
          orderBy: { createdAt: 'asc' },
        })
      : null;
    // Merges into an account that already existed (instead of creating a new one).
    const mergedIntoExisting = user !== null;

    if (!user) {
      // BUG FIXED: when the email is not verified (Discord never is; GitHub sometimes),
      // the previous code always tried to create a new User, without checking whether one
      // with that email already existed - if it did (e.g. an account made with Google, or
      // by password), Prisma blew up with P2002 (unique constraint) and the request
      // failed with an ugly 500.
      //
      // The fix is NOT to go back to auto-merging (that was the account takeover
      // vulnerability we already fixed) - it is just to detect the collision and return a
      // clear error telling the user to sign in through the original method and link this
      // account manually afterwards, from the profile settings (linkIdentity() flow,
      // which requires a valid session before attaching the provider).
      const emailTaken = await this.prisma.user.findFirst({
        where: { email: emailEquals(data.email) },
        select: { id: true },
      });

      if (emailTaken) {
        throw new OAuthAccountConflictException(data.email);
      }

      try {
        user = await this.prisma.user.create({
          data: {
            id: randomUUID(),
            email: data.email,
            name: data.name,
            avatarUrl: trustedProviderAvatar(data.photo),
            // Explicit (even though equal to the schema default): the OAuth provider has
            // already handled the email, see User.emailVerifiedAt.
            emailVerifiedAt: new Date(),
          },
        });
      } catch (err: unknown) {
        // Rare race: two simultaneous logins both pass the check above before either of
        // them creates the User. We catch the P2002 here too, instead of letting it bubble
        // up as a generic unhandled error.
        if (isUniqueViolation(err)) {
          throw new OAuthAccountConflictException(data.email);
        }
        throw err;
      }
    }

    // `user` already existed (verified email matching a previous account) or has just
    // been created - checking only makes sense in the first case, but always calling it
    // is harmless (a freshly created account is never BANNED/SUSPENDED).
    this.accountGuard.assertAccountIsUsable(user);

    if (mergedIntoExisting) {
      // SCR-001: see oauth-merge.policy.ts. Password signup does not require email
      // confirmation, so the email verified by the provider is what proves who owns the
      // account.
      user = await neutralizePreexistingCredential(
        {
          replacePassword: async (supabaseAuthId, newPassword) => {
            const { error } =
              await this.clients.admin.auth.admin.updateUserById(
                supabaseAuthId,
                { password: newPassword },
              );
            return error
              ? {
                  message: error.message,
                  status: error.status,
                  code: error.code,
                }
              : null;
          },
          revokeSessions: (userId) =>
            this.sessionState.bumpTokenVersion(userId),
          generatePassword: () => randomBytes(32).toString('hex'),
        },
        user,
        await this.prisma.identity.count({ where: { userId: user.id } }),
      );

      // The provider confirmed that the email belongs to this person (we only get here
      // with emailVerified === true): a password account still unverified becomes
      // verified. The old credential (possibly created by a third party) has just been
      // neutralized above.
      if (user.emailVerifiedAt === null) {
        user = await this.prisma.user.update({
          where: { id: user.id },
          data: { emailVerifiedAt: new Date() },
        });
      }
    }

    await this.prisma.identity.create({
      data: {
        userId: user.id,
        provider: data.provider,
        providerAccountId: data.providerAccountId,
        accessToken: encryptTokenNullable(data.accessToken),
        refreshToken: encryptTokenNullable(data.refreshToken),
        scope: data.scope ?? null,
      },
    });

    return user;
  }

  /**
   * "Link account" flow: an already authenticated user (identified by the signed
   * state, see createLinkState/consumeLinkState) attaches a new provider to
   * their existing User, instead of creating/looking up by email.
   */
  async linkIdentity(userId: string, data: OAuthProfileData): Promise<User> {
    const existingIdentity = await this.prisma.identity.findUnique({
      where: {
        provider_providerAccountId: {
          provider: data.provider,
          providerAccountId: data.providerAccountId,
        },
      },
    });

    if (existingIdentity && existingIdentity.userId !== userId) {
      throw new ConflictException(
        'This provider account is already linked to another user.',
      );
    }

    if (existingIdentity) {
      await this.prisma.identity.update({
        where: { id: existingIdentity.id },
        data: {
          // Same encryption applied in resolveIdentity() - see the comment there. And the
          // same care: if the provider does not resend a new token (undefined), preserve the
          // existing encrypted value instead of deleting it - do not use
          // encryptTokenNullable() directly here, as it would return an explicit `null` and
          // overwrite the stored token.
          accessToken: data.accessToken
            ? encryptToken(data.accessToken)
            : existingIdentity.accessToken,
          refreshToken: data.refreshToken
            ? encryptToken(data.refreshToken)
            : existingIdentity.refreshToken,
          scope: data.scope ?? existingIdentity.scope,
        },
      });
    } else {
      await this.prisma.identity.create({
        data: {
          userId,
          provider: data.provider,
          providerAccountId: data.providerAccountId,
          accessToken: encryptTokenNullable(data.accessToken),
          refreshToken: encryptTokenNullable(data.refreshToken),
          scope: data.scope ?? null,
        },
      });
    }

    return this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
  }

  /**
   * Decrypts the OAuth tokens of an Identity for internal use of the backend
   * itself (e.g. calling the Google Calendar API in the Phase 4 sync).
   * Must NEVER be called from a controller that returns the result directly to
   * the client - plaintext accessToken/refreshToken cannot leave the server
   * process.
   */
  async getDecryptedProviderTokens(
    userId: string,
    provider: Provider,
  ): Promise<{
    accessToken: string | null;
    refreshToken: string | null;
  } | null> {
    const record = await this.prisma.identity.findFirst({
      where: { userId, provider },
    });

    if (!record) return null;

    return {
      accessToken: decryptTokenNullable(record.accessToken),
      refreshToken: decryptTokenNullable(record.refreshToken),
    };
  }

  /**
   * Issue #38: "Disconnect Google Calendar". Revokes the refresh token with
   * Google (so that it also stops being valid on their side, not just us
   * ceasing to use it) and clears refreshToken/scope on our Identity - the
   * Identity itself stays (Google login keeps working, only Calendar access is
   * removed).
   *
   * Does not delete accessToken: it stays valid for ~1h and gives access to
   * nothing that normal login did not already give; only the refreshToken is
   * sensitive in the long term.
   */
  async disconnectGoogleCalendar(userId: string): Promise<void> {
    const identity = await this.prisma.identity.findFirst({
      where: { userId, provider: Provider.GOOGLE },
    });

    if (!identity) return;

    const refreshToken = decryptTokenNullable(identity.refreshToken);

    if (refreshToken) {
      try {
        const res = await fetch(GOOGLE_REVOKE_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ token: refreshToken }),
          signal: AbortSignal.timeout(OAUTH_HTTP_TIMEOUT_MS),
        });
        // Best-effort: if Google no longer recognizes the token (e.g. the person revoked it
        // manually at myaccount.google.com/permissions earlier), we do not block the local
        // cleanup because of that.
        if (!res.ok) {
          this.logger.warn(
            `Revoke of the Google refresh token returned ${res.status}, continuing with the local cleanup.`,
          );
        }
      } catch (err: unknown) {
        this.logger.warn(
          `Failed to reach the Google revoke endpoint: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    await this.prisma.identity.update({
      where: { id: identity.id },
      data: { refreshToken: null, scope: null },
    });
  }
}
