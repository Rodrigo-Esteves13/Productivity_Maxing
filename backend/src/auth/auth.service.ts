import { Injectable } from '@nestjs/common';
import {
  ApiKeyScope,
  CommuteMode,
  Provider,
  Role,
  SessionRevokeReason,
  User,
} from '@prisma/client';
import 'multer';
import { PrismaService } from '../prisma/prisma.service';
import { SessionStateService } from '../account-status/session-state.service';
import { JwtPayload } from './interfaces/jwt-payload.interface';
import { ApiKeyService } from './services/api-key.service';
import { AvatarService } from './services/avatar.service';
import { OAuthIdentityService } from './services/oauth-identity.service';
import type { OAuthProfileData } from './services/oauth-profile.interface';
import {
  PasswordAuthService,
  type RegisterOutcome,
} from './services/password-auth.service';
import { EmailVerificationService } from './services/email-verification.service';
import {
  TwoFactorService,
  type TwoFactorClientInfo,
} from './services/two-factor.service';
import {
  SessionTokenService,
  type AccessSessionStatus,
} from './services/session-token.service';
import { SupabaseClientsService } from './services/supabase-clients.service';
import { releaseClassGroupsOfDeletedUser } from '../class-groups/class-group-account-cleanup.util';
import { removeTaskAttachmentFiles } from '../tasks/task-attachments.service';
import { removeNotebookFilesOfDeletedUser } from '../notebook/notebook-account-cleanup.util';

/**
 * Facade of the authentication module. The implementation lives in small
 * services (./services folder), each with one responsibility:
 * - OAuthIdentityService: login/signup and "link account" via OAuth
 * - PasswordAuthService: email + password (Supabase Auth), recovery
 * - AvatarService: profile photo
 * - SessionTokenService: JWT, CSRF, "link account" state
 * - UserSessionsService: per-device sessions and refresh tokens (used
 *   directly by AuthController)
 * - ApiKeyService: API keys
 * - AccountGuardService: banned/suspended account rules (used by both login
 *   flows)
 *
 * This class keeps the same public API as always (controller, strategies and
 * other modules do not change) and only has the logic that belongs to none of
 * the services above: profile and account deletion.
 */
@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private clients: SupabaseClientsService,
    private sessionState: SessionStateService,
    private oauth: OAuthIdentityService,
    private password: PasswordAuthService,
    private avatars: AvatarService,
    private tokens: SessionTokenService,
    private apiKeys: ApiKeyService,
    private emailVerification: EmailVerificationService,
    private twoFactor: TwoFactorService,
  ) {}

  // PERFIL (nome + avatar)

  async updateProfile(
    userId: string,
    data: {
      name?: string;
      commuteMinutes?: number | null;
      commuteMode?: CommuteMode;
      homeAddress?: string | null;
      campusAddress?: string | null;
      quietHoursStart?: number | null;
      quietHoursEnd?: number | null;
      deadlineEmailReminders?: boolean;
      deadlinePushReminders?: boolean;
      mutedPushKinds?: string[];
      spacedReviewsEnabled?: boolean;
      notesPrivateByDefault?: boolean;
    },
  ): Promise<User> {
    // Each field only enters the Prisma `data` if it actually came in the request - a
    // partial PATCH (e.g. only { quietHoursStart: 1380 }) can never erase the other
    // fields that were not sent. An explicit `null` in the optional fields (commute,
    // addresses, quiet hours) clears the value (E-05); in the required fields
    // (booleans, commuteMode) it is ignored, instead of blowing up in Prisma.
    return this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.commuteMinutes !== undefined
          ? { commuteMinutes: data.commuteMinutes }
          : {}),
        ...(data.commuteMode != null ? { commuteMode: data.commuteMode } : {}),
        ...(data.homeAddress !== undefined
          ? { homeAddress: data.homeAddress }
          : {}),
        ...(data.campusAddress !== undefined
          ? { campusAddress: data.campusAddress }
          : {}),
        ...(data.quietHoursStart !== undefined
          ? { quietHoursStart: data.quietHoursStart }
          : {}),
        ...(data.quietHoursEnd !== undefined
          ? { quietHoursEnd: data.quietHoursEnd }
          : {}),
        ...(data.deadlineEmailReminders != null
          ? { deadlineEmailReminders: data.deadlineEmailReminders }
          : {}),
        ...(data.deadlinePushReminders != null
          ? { deadlinePushReminders: data.deadlinePushReminders }
          : {}),
        ...(data.mutedPushKinds != null
          ? { mutedPushKinds: [...new Set(data.mutedPushKinds)] }
          : {}),
        ...(data.spacedReviewsEnabled != null
          ? { spacedReviewsEnabled: data.spacedReviewsEnabled }
          : {}),
        ...(data.notesPrivateByDefault != null
          ? { notesPrivateByDefault: data.notesPrivateByDefault }
          : {}),
      },
    });
  }

  /**
   * Permanently deletes the account: removes the avatar from Storage, the real
   * credential in Supabase Auth (if it is an email+password account -
   * OAuth-only accounts have none) and the User from the DB. `onDelete: Cascade`
   * in schema.prisma takes care of Identity, Task and ApiKey automatically - we
   * do not need to delete each table by hand here.
   *
   * Order matters: we delete Supabase Auth BEFORE the local User. If we did it
   * the other way round and the Supabase step failed halfway, a "ghost" account
   * would remain without a local mirror but still with a valid login - the same
   * bug we are fixing, only worse (without any local record to realize that it
   * should have been deleted).
   *
   * This is irreversible. The controller is responsible for clearing the session
   * cookies after calling this.
   */
  async deleteAccount(userId: string): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
    });

    // Before everything else: if it fails (storage), nothing irreversible has happened.
    await releaseClassGroupsOfDeletedUser(
      this.prisma,
      this.clients.admin,
      userId,
    );
    await removeTaskAttachmentFiles(this.prisma, this.clients.admin, userId);
    await removeNotebookFilesOfDeletedUser(
      this.prisma,
      this.clients.admin,
      userId,
    );

    if (user.supabaseAuthId) {
      const { error } = await this.clients.admin.auth.admin.deleteUser(
        user.supabaseAuthId,
      );
      // "User not found" means it no longer exists on the Supabase side (e.g. deleted
      // manually before) - in that case all is well, we move on to delete the rest. Any
      // other error aborts, so that we never end up with the local User deleted but the
      // credential still alive.
      if (error && !/not.*found/i.test(error.message)) {
        throw error;
      }
    }

    await this.avatars.deleteAvatarFileIfOwned(user.avatarUrl);

    // Task.area is Restrict and the user may have private Areas (Area.ownerId is
    // Cascade): delete the tasks first, otherwise the Area cascade may clash with the
    // Restrict. All in the same transaction - either delete everything or nothing.
    await this.prisma.$transaction([
      this.prisma.task.deleteMany({ where: { userId } }),
      this.prisma.user.delete({ where: { id: userId } }),
    ]);
    // Without this, the JWT of the deleted account would still pass until the cache expired.
    this.sessionState.invalidate(userId);
  }

  // - OAuth (see services/oauth-identity.service.ts) ---

  resolveIdentity(data: OAuthProfileData): Promise<User> {
    return this.oauth.resolveIdentity(data);
  }

  linkIdentity(userId: string, data: OAuthProfileData): Promise<User> {
    return this.oauth.linkIdentity(userId, data);
  }

  getDecryptedProviderTokens(
    userId: string,
    provider: Provider,
  ): Promise<{
    accessToken: string | null;
    refreshToken: string | null;
  } | null> {
    return this.oauth.getDecryptedProviderTokens(userId, provider);
  }

  disconnectGoogleCalendar(userId: string): Promise<void> {
    return this.oauth.disconnectGoogleCalendar(userId);
  }

  // - Email + password (see services/password-auth.service.ts) ---

  registerWithPassword(data: {
    email: string;
    password: string;
    name?: string;
  }): Promise<RegisterOutcome> {
    return this.password.registerWithPassword(data);
  }

  completePasswordLink(
    token: string,
    password: string,
  ): Promise<{ email: string }> {
    return this.password.completePasswordLink(token, password);
  }

  loginWithPassword(email: string, password: string): Promise<User> {
    return this.password.loginWithPassword(email, password);
  }

  // - 2FA (see services/two-factor.service.ts) ---

  requiresTwoFactor(user: Pick<User, 'twoFactorEnabledAt'>): boolean {
    return this.twoFactor.requiresChallenge(user);
  }

  createTwoFactorChallenge(user: Pick<User, 'id'>): string {
    return this.twoFactor.createChallengeToken(user);
  }

  completeTwoFactorLogin(
    token: string,
    code: string,
    client?: TwoFactorClientInfo,
  ): Promise<User> {
    return this.twoFactor.completeLogin(token, code, client);
  }

  twoFactorStatus(userId: string) {
    return this.twoFactor.getStatus(userId);
  }

  beginTwoFactorSetup(userId: string) {
    return this.twoFactor.beginSetup(userId);
  }

  confirmTwoFactorSetup(userId: string, code: string) {
    return this.twoFactor.confirmSetup(userId, code);
  }

  disableTwoFactor(userId: string, code: string): Promise<void> {
    return this.twoFactor.disable(userId, code);
  }

  // - Email verification (see services/email-verification.service.ts) ---

  needsEmailVerification(user: Pick<User, 'emailVerifiedAt'>): boolean {
    return this.emailVerification.needsVerification(user);
  }

  verifyEmail(token: string): Promise<{ email: string }> {
    return this.emailVerification.verify(token);
  }

  resendVerificationEmail(email: string): Promise<void> {
    return this.emailVerification.resend(email);
  }

  forgotPassword(email: string): Promise<void> {
    return this.password.forgotPassword(email);
  }

  // Changes the password using the Supabase recovery token and ends all sessions of
  // the account (E-02). Does not open a session: the user then signs in through the
  // normal login (which still goes through 2FA).
  async completePasswordReset(
    accessToken: string,
    newPassword: string,
  ): Promise<void> {
    const userId = await this.password.completePasswordReset(
      accessToken,
      newPassword,
    );
    if (userId) await this.tokens.revokeAllSessions(userId);
  }

  setPassword(
    userId: string,
    newPassword: string,
    currentPassword?: string,
  ): Promise<void> {
    return this.password.setPassword(userId, newPassword, currentPassword);
  }

  // - Avatar (see services/avatar.service.ts) ---

  uploadAvatar(userId: string, file: Express.Multer.File): Promise<User> {
    return this.avatars.uploadAvatar(userId, file);
  }

  removeAvatar(userId: string): Promise<User> {
    return this.avatars.removeAvatar(userId);
  }

  // - Session tokens, CSRF and OAuth state (see services/session-token.service.ts) ---

  verifyAccessTokenCookie(
    token: string | undefined,
    options?: { ignoreExpiration?: boolean },
  ): JwtPayload | null {
    return this.tokens.verifyAccessTokenCookie(token, options);
  }

  issueJwt(user: User, sessionId: string): string {
    return this.tokens.issueJwt(user, sessionId);
  }

  revokeAllSessions(
    userId: string,
    keepSessionId?: string,
    reason?: SessionRevokeReason,
  ): Promise<User> {
    return this.tokens.revokeAllSessions(userId, keepSessionId, reason);
  }

  generateCsrfToken(): string {
    return this.tokens.generateCsrfToken();
  }

  createLinkState(userId: string, provider: Provider): string {
    return this.tokens.createLinkState(userId, provider);
  }

  consumeLinkState(
    state: string,
    provider: Provider,
    sessionCookie: string | undefined,
  ): Promise<string> {
    return this.tokens.consumeLinkState(state, provider, sessionCookie);
  }

  getAccessSessionStatus(payload: JwtPayload): Promise<AccessSessionStatus> {
    return this.tokens.getAccessSessionStatus(payload);
  }

  // - API keys (see services/api-key.service.ts) ---

  listApiKeys(userId: string): ReturnType<ApiKeyService['listApiKeys']> {
    return this.apiKeys.listApiKeys(userId);
  }

  generateApiKey(
    userId: string,
    name: string,
    requestedScope: ApiKeyScope,
    requesterRole: Role,
  ): ReturnType<ApiKeyService['generateApiKey']> {
    return this.apiKeys.generateApiKey(
      userId,
      name,
      requestedScope,
      requesterRole,
    );
  }

  validateApiKey(
    incomingToken: string,
  ): Promise<{ user: User; scope: ApiKeyScope } | null> {
    return this.apiKeys.validateApiKey(incomingToken);
  }

  renameApiKey(
    userId: string,
    keyId: string,
    name: string,
  ): ReturnType<ApiKeyService['renameApiKey']> {
    return this.apiKeys.renameApiKey(userId, keyId, name);
  }

  revokeApiKey(
    userId: string,
    keyId: string,
  ): ReturnType<ApiKeyService['revokeApiKey']> {
    return this.apiKeys.revokeApiKey(userId, keyId);
  }
}
