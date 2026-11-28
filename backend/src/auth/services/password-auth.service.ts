import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { User } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { MailService } from '../../mail/mail.service';
import { getFrontendUrl } from '../../config/app.config';
import { AccountGuardService } from './account-guard.service';
import { SupabaseClientsService } from './supabase-clients.service';
import { canPasswordCredentialOpenAccount } from '../password-link.policy';
import {
  COOLDOWN_PRUNE_THRESHOLD,
  EMAIL_NOT_VERIFIED_CODE,
  EmailVerificationService,
  RESEND_COOLDOWN_MS,
} from './email-verification.service';
import { PasswordLinkService } from './password-link.service';
import { runInBackground } from '../../common/background.util';
import { emailEquals, normalizeEmail } from '../email.util';

// Local part of an email, without characters that affect the Prisma LIKE.
const LOGIN_HANDLE_PATTERN = /^[a-z0-9.+-]{1,64}$/i;

// Same URL used in AuthController for the OAuth redirects - used here only for the
// `redirectTo` of the Supabase password recovery email, which has to point to one
// of our pages (ResetPassword.tsx) able to complete the recovery session and call
// updateUser({ password }).
const FRONTEND_URL = getFrontendUrl();

// Supabase signup errors translated into our messages. The Supabase error.message
// is never returned to the client (internal text, may change between versions and
// reveal details of the project configuration).
const SIGNUP_RATE_LIMIT_MESSAGE = 'Too many attempts. Please try again later.';
const SIGNUP_ERROR_MESSAGES: Record<string, string> = {
  weak_password: 'This password is too weak. Use a longer one.',
  email_address_invalid: 'Enter a valid email address.',
  over_email_send_rate_limit: SIGNUP_RATE_LIMIT_MESSAGE,
  over_request_rate_limit: SIGNUP_RATE_LIMIT_MESSAGE,
};
const PASSWORD_UPDATE_FAILED_MESSAGE =
  'Could not update the password. Please try again.';
export const RESET_LINK_INVALID_CODE = 'RESET_LINK_INVALID';
const RESET_LINK_INVALID_MESSAGE =
  'This reset link is invalid or has expired. Request a new one.';
const CURRENT_PASSWORD_REQUIRED_MESSAGE = 'Enter your current password.';
const CURRENT_PASSWORD_WRONG_MESSAGE = 'Your current password is incorrect.';
const SIGNUP_FALLBACK_MESSAGE =
  'Could not create the account. Please try again.';
const ACCOUNT_EXISTS_MESSAGE = 'An account with this email already exists.';
// Ceiling of emails remembered in the forgot-password cooldown (in memory, this
// instance only, see S-34). When full, forgets the oldest ones.
const FORGOT_PASSWORD_MAX_TRACKED_EMAILS = 10_000;

// Signup with an email that already has an account without a password: no new
// account or session, only the email with the link to add one (see
// PasswordLinkService).
export type RegisterOutcome =
  | { kind: 'created'; user: User }
  | { kind: 'password-link-sent'; email: string };

@Injectable()
export class PasswordAuthService {
  private readonly logger = new Logger(PasswordAuthService.name);
  // Normalized email -> last forgot-password request (S-11).
  private readonly forgotPasswordSentAt = new Map<string, number>();

  constructor(
    private prisma: PrismaService,
    private clients: SupabaseClientsService,
    private mailService: MailService,
    private accountGuard: AccountGuardService,
    private emailVerification: EmailVerificationService,
    private passwordLink: PasswordLinkService,
  ) {}

  // LOGIN/SIGNUP BY EMAIL+PASSWORD (via Supabase Auth)
  // We do not store or validate passwords here, that is the responsibility of
  // Supabase Auth (auth.users, hashing, etc.). The backend only acts as a proxy:
  // 1. Asks Supabase to create/authenticate the user.
  // 2. Syncs a mirror User in our own `public.User` table (the same table already
  //    used by the OAuth flow), indexed by email.
  // 3. Issues OUR normal JwtService, so that the rest of the app (guards,
  //    JwtStrategy, /auth/me, etc.) does not need to know Supabase exists.

  async registerWithPassword(data: {
    email: string;
    password: string;
    name?: string;
  }): Promise<RegisterOutcome> {
    // Registering by password an email that already has an account NEVER opens a
    // session on it, with or without REQUIRE_EMAIL_VERIFICATION. Without this,
    // syncLocalUser() would return that existing account and anyone could get into
    // someone else's account just by "registering" with their email (SCR-002, see
    // password-link.policy.ts).
    // - Account without a password (Google/GitHub/Discord): sends to the owner's inbox
    //   the link to choose one, the same account then accepts both logins. The password
    //   of this request is discarded.
    // - Account that already has a password: 409, just sign in.
    const existingLocal = await this.prisma.user.findFirst({
      where: { email: emailEquals(data.email) },
      orderBy: { createdAt: 'asc' },
    });
    if (existingLocal) {
      if (!this.passwordLink.canLink(existingLocal)) {
        throw new ConflictException(ACCOUNT_EXISTS_MESSAGE);
      }
      runInBackground(
        this.passwordLink.send(existingLocal),
        this.logger,
        'Password link email',
      );
      return { kind: 'password-link-sent', email: data.email };
    }

    const { data: signUpData, error } = await this.clients.anon.auth.signUp({
      email: data.email,
      password: data.password,
      options: data.name ? { data: { name: data.name } } : undefined,
    });

    if (error) {
      if (/already registered|already exists/i.test(error.message)) {
        throw new ConflictException(ACCOUNT_EXISTS_MESSAGE);
      }
      this.logger.warn(`Supabase signUp failed: ${error.code ?? 'no code'}`);
      throw new BadRequestException(
        SIGNUP_ERROR_MESSAGES[error.code ?? ''] ?? SIGNUP_FALLBACK_MESSAGE,
      );
    }

    if (!signUpData.user) {
      // Happens if the Supabase project requires email confirmation and there is no
      // session yet, the user has to confirm before signing in.
      throw new UnauthorizedException(
        'Check your email to confirm your account before logging in.',
      );
    }

    this.logger.log(`New user registered via Supabase: ${signUpData.user.id}`);
    const user = await this.syncLocalUser(
      data.email,
      data.name,
      signUpData.user.id,
    );

    // Verification ON: sends the link right now. The controller does not open a session
    // while the email is not verified (needsEmailVerification). Without waiting for
    // SMTP: a slow send left the signup hanging and a refresh halfway gave "account
    // already exists".
    if (this.emailVerification.needsVerification(user)) {
      runInBackground(
        this.emailVerification.sendVerificationEmail(user),
        this.logger,
        'Verification email',
      );
    }
    return { kind: 'created', user };
  }

  /**
   * Link page (POST /auth/password-link): creates the password of the account
   * that did not have one yet. Whoever clicked proved the email is theirs, so
   * the email becomes verified. Does not open a session: the normal login that
   * follows still goes through 2FA.
   */
  async completePasswordLink(
    token: string,
    password: string,
  ): Promise<{ email: string }> {
    const user = await this.passwordLink.consume(token);
    this.accountGuard.assertAccountIsUsable(user);
    await this.setPassword(user.id, password);
    if (user.emailVerifiedAt === null) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { emailVerifiedAt: new Date() },
      });
    }
    this.logger.log(`Password added by link: user ${user.id}`);
    return { email: user.email };
  }

  /**
   * Login accepts the email or just the part before the @ (e.g. "A047610"
   * instead of "a047610@universidade.pt"). Without @ it only gets in if there is
   * exactly one account with that email start; otherwise it is the same
   * "Invalid credentials." as a wrong password, so as not to reveal accounts.
   */
  async resolveLoginEmail(identifier: string): Promise<string> {
    if (identifier.includes('@')) return identifier;
    if (!LOGIN_HANDLE_PATTERN.test(identifier)) {
      throw new UnauthorizedException('Invalid credentials.');
    }
    const matches = await this.prisma.user.findMany({
      where: {
        email: { startsWith: `${identifier}@`, mode: 'insensitive' },
      },
      select: { email: true },
      take: 2,
    });
    if (matches.length !== 1) {
      throw new UnauthorizedException('Invalid credentials.');
    }
    return matches[0].email;
  }

  async loginWithPassword(identifier: string, password: string): Promise<User> {
    const email = await this.resolveLoginEmail(identifier);
    const { data, error } = await this.clients.anon.auth.signInWithPassword({
      email,
      password,
    });

    if (error || !data.user) {
      throw new UnauthorizedException('Invalid credentials.');
    }

    const name =
      (data.user.user_metadata?.name as string | undefined) ?? undefined;
    const user = await this.syncLocalUser(email, name, data.user.id);

    // Right password but email not yet verified (only happens with the
    // REQUIRE_EMAIL_VERIFICATION flag on). Stable code for the frontend to show
    // "verify your email" + resend button, instead of a misleading "invalid
    // credentials". Does not resend by itself on each failed login (that would allow
    // flooding the mailbox).
    if (this.emailVerification.needsVerification(user)) {
      throw new ForbiddenException({
        code: EMAIL_NOT_VERIFIED_CODE,
        message: 'Please verify your email before signing in.',
      });
    }
    return user;
  }

  /**
   * Ensures there is a mirror User in our DB for the email authenticated by
   * Supabase, the same "find or create by email" logic already used in
   * resolveIdentity() of the OAuth flow, so that both paths converge on the same
   * user when the email matches.
   *
   * Also saves/updates supabaseAuthId - this is what deleteAccount uses later to
   * be able to delete the real credential, not just the local mirror. The
   * "if (!existing.supabaseAuthId)" backfill covers users who already existed
   * before this field.
   */
  private async syncLocalUser(
    email: string,
    name?: string,
    supabaseAuthId?: string,
  ): Promise<User> {
    // Email case-insensitively (E-01): an account registered as "Rodrigo@x.pt" has to
    // open with "rodrigo@x.pt". First by the Supabase credential (exact link, covers
    // old duplicates that only differ in case), then by email.
    const existing =
      (supabaseAuthId
        ? await this.prisma.user.findUnique({ where: { supabaseAuthId } })
        : null) ??
      (await this.prisma.user.findFirst({
        where: { email: emailEquals(email) },
        orderBy: { createdAt: 'asc' },
      }));
    if (existing) {
      // Straight to the DB (not to the AccountStatusService cache) - login is rare enough
      // not to be worth optimizing, and it is the moment when an already expired
      // suspension should really be fixed before issuing a new JWT, not just "treated as
      // active" on the next read.
      this.accountGuard.assertAccountIsUsable(existing);

      // SCR-002: a Supabase credential created by someone else with this email (e.g. a
      // direct signUp with the anon key) does not open the account. Same message as a
      // wrong password, so as not to confirm anything to anyone.
      if (supabaseAuthId) {
        const oauthIdentityCount = existing.supabaseAuthId
          ? 0
          : await this.prisma.identity.count({
              where: { userId: existing.id },
            });
        if (
          !canPasswordCredentialOpenAccount(
            existing,
            supabaseAuthId,
            oauthIdentityCount,
          )
        ) {
          this.logger.warn(
            `Password login refused: credential not linked to user ${existing.id}`,
          );
          throw new UnauthorizedException('Invalid credentials.');
        }
      }

      if (supabaseAuthId && existing.supabaseAuthId !== supabaseAuthId) {
        return this.prisma.user.update({
          where: { id: existing.id },
          data: { supabaseAuthId },
        });
      }
      return existing;
    }

    // Only password signups go through here: they are born with an EXPLICIT
    // emailVerifiedAt = null (the schema default is `now()`, which only serves old
    // accounts and OAuth) - nobody has proven yet that the email is theirs. Without the
    // REQUIRE_EMAIL_VERIFICATION flag this blocks nothing.
    return this.prisma.user.create({
      data: {
        id: randomUUID(),
        email: normalizeEmail(email),
        name,
        supabaseAuthId,
        emailVerifiedAt: null,
      },
    });
  }

  // PASSWORD RECOVERY / SETTING

  /**
   * Generates the recovery link through the Supabase Admin API (`generateLink`,
   * which only CREATES the link - never sends anything by itself) and we send it
   * ourselves, with our HTML, via MailService/SMTP. This way we completely avoid
   * the Supabase email system (rate limit of 2/hour without own SMTP, template
   * only editable with SMTP configured there, generic sender) - the design
   * always stays under our control.
   *
   * The response is always generic in the controller, regardless of the result
   * here - this avoids confirming to an attacker whether a given email has an
   * account (email enumeration). generateLink fails for emails that have no
   * credential in Supabase Auth (OAuth-only accounts, or never registered
   * emails) - that case is expected and silently ignored.
   */
  //
  // S-11: everything runs in the background, so the response goes out in the same
  // time on every path (OAuth-only account, password account, email without account,
  // cooldown). And a normalized email only gets 1 request per RESEND_COOLDOWN_MS,
  // whatever IP it comes from (@Throttle is per IP only).
  forgotPassword(email: string): Promise<void> {
    const key = normalizeEmail(email);
    const now = Date.now();
    const last = this.forgotPasswordSentAt.get(key);
    if (last !== undefined && now - last < RESEND_COOLDOWN_MS) {
      return Promise.resolve();
    }
    this.forgotPasswordSentAt.delete(key);
    this.forgotPasswordSentAt.set(key, now);
    this.pruneForgotPasswordCooldowns(now);

    runInBackground(
      this.sendForgotPasswordEmail(email),
      this.logger,
      'Forgot password',
    );
    return Promise.resolve();
  }

  // Removes the entries past the cooldown; if still over the ceiling, forgets the
  // oldest ones (the Map keeps insertion order).
  private pruneForgotPasswordCooldowns(now: number): void {
    if (this.forgotPasswordSentAt.size < COOLDOWN_PRUNE_THRESHOLD) return;
    for (const [key, at] of this.forgotPasswordSentAt) {
      if (now - at >= RESEND_COOLDOWN_MS) this.forgotPasswordSentAt.delete(key);
    }
    for (const key of this.forgotPasswordSentAt.keys()) {
      if (
        this.forgotPasswordSentAt.size <= FORGOT_PASSWORD_MAX_TRACKED_EMAILS
      ) {
        return;
      }
      this.forgotPasswordSentAt.delete(key);
    }
  }

  private async sendForgotPasswordEmail(email: string): Promise<void> {
    // Account without a password (OAuth-only): Supabase has nothing to recover, or has
    // an orphan credential that does not open the account (SCR-002). Sends our link to
    // choose the password.
    const local = await this.prisma.user.findFirst({
      where: { email: emailEquals(email) },
      orderBy: { createdAt: 'asc' },
    });
    // Already runs in the background (see forgotPassword): waiting is fine here.
    if (local && this.passwordLink.canLink(local)) {
      await this.passwordLink.send(local);
      return;
    }

    const { data, error } = await this.clients.admin.auth.admin.generateLink({
      type: 'recovery',
      email,
      options: { redirectTo: `${FRONTEND_URL}/reset-password` },
    });

    if (error || !data.properties?.action_link) {
      if (!/user not found/i.test(error?.message ?? '')) {
        this.logger.error('Error generating the password reset link', error);
      }
      return;
    }

    await this.mailService.sendPasswordResetEmail(
      email,
      data.properties.action_link,
    );
  }

  /**
   * End of "forgot my password" (E-02). Before, ResetPassword.tsx called
   * supabase.auth.updateUser directly from the browser and the backend never
   * knew: the old sessions (7-day cookie) stayed alive. Now the browser sends the
   * access token of the recovery session; Supabase validates it (getUser), the
   * password changes through the admin API and we return the id of the local
   * User so the caller can end all sessions. Only the email owner can get that
   * token (password login never hands Supabase tokens to the browser).
   *
   * Returns null when the credential is not linked to any local User (orphan
   * credential, SCR-002): the password changes anyway, there are no sessions of
   * ours to end.
   */
  async completePasswordReset(
    accessToken: string,
    newPassword: string,
  ): Promise<string | null> {
    const { data, error } = await this.clients.admin.auth.getUser(accessToken);
    if (error || !data.user) {
      // 400 (not 401): the frontend interceptor treats 401 as "session expired" and would
      // redirect to /login without showing anything.
      throw new BadRequestException({
        code: RESET_LINK_INVALID_CODE,
        message: RESET_LINK_INVALID_MESSAGE,
      });
    }
    const { error: updateError } =
      await this.clients.admin.auth.admin.updateUserById(data.user.id, {
        password: newPassword,
      });
    if (updateError) {
      this.logger.warn(
        `Supabase updateUserById failed on reset: ${updateError.code ?? 'no code'}`,
      );
      throw new BadRequestException(
        SIGNUP_ERROR_MESSAGES[updateError.code ?? ''] ??
          PASSWORD_UPDATE_FAILED_MESSAGE,
      );
    }
    const local = await this.prisma.user.findUnique({
      where: { supabaseAuthId: data.user.id },
      select: { id: true },
    });
    this.logger.log(
      `Password reset via recovery: ${local ? `user ${local.id}` : 'no local User'}`,
    );
    return local?.id ?? null;
  }

  /**
   * Sets (or changes) the password of a user already authenticated by our session
   * (JwtAuthGuard) - does not ask for the current password, because the valid
   * session already proves ownership of the account.
   *
   * - If the User already has supabaseAuthId (already had a password, or had
   *   linked one before): updates the existing credential via the admin API.
   * - If not (account created by OAuth only): creates the credential in Supabase
   *   Auth now (admin.createUser, with the Service Role Key), and saves the
   *   resulting supabaseAuthId on the local User - from here on this account can
   *   sign in with email+password and use "Forgot my password" normally.
   */
  // Confirms the current password through Supabase itself (same path as login). Own
  // message without Supabase details; the route throttle (5/min) stops serial
  // attempts.
  private async assertCurrentPassword(
    email: string,
    currentPassword: string | undefined,
  ): Promise<void> {
    if (!currentPassword) {
      throw new BadRequestException(CURRENT_PASSWORD_REQUIRED_MESSAGE);
    }
    const { error } = await this.clients.anon.auth.signInWithPassword({
      email,
      password: currentPassword,
    });
    if (error) {
      throw new UnauthorizedException(CURRENT_PASSWORD_WRONG_MESSAGE);
    }
  }

  async setPassword(
    userId: string,
    newPassword: string,
    currentPassword?: string,
  ): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
    });

    if (user.supabaseAuthId) {
      // Account that already has a password: confirm the current one before changing it.
      await this.assertCurrentPassword(user.email, currentPassword);
      const { error } = await this.clients.admin.auth.admin.updateUserById(
        user.supabaseAuthId,
        { password: newPassword },
      );
      if (error) {
        this.logger.warn(
          `Supabase updateUserById failed: ${error.code ?? 'no code'}`,
        );
        throw new BadRequestException(PASSWORD_UPDATE_FAILED_MESSAGE);
      }
      return;
    }

    const { data, error } = await this.clients.admin.auth.admin.createUser({
      email: user.email,
      password: newPassword,
      email_confirm: true,
    });

    if (!error && data.user) {
      await this.prisma.user.update({
        where: { id: userId },
        data: { supabaseAuthId: data.user.id },
      });
      return;
    }

    // Desync: a credential already exists in Supabase Auth for this email (e.g. an old
    // signup/test with a password that never got associated with this local User), so
    // the createUser above rejected it as a duplicate. Instead of failing, we solve it
    // ourselves: we use generateLink() only so that Supabase returns the `user.id`
    // matching this email (it works even without sending the generated link anywhere -
    // we only care about the user data), save that supabaseAuthId on the local User,
    // and update the password on it.
    const alreadyRegistered = /already.*registered|already.*exists/i.test(
      error?.message ?? '',
    );

    if (!alreadyRegistered) {
      throw new BadRequestException(PASSWORD_UPDATE_FAILED_MESSAGE);
    }

    const { data: linkData, error: linkError } =
      await this.clients.admin.auth.admin.generateLink({
        type: 'recovery',
        email: user.email,
      });

    if (linkError || !linkData.user) {
      throw new ConflictException(
        'Could not create a password for this account. If you already have a password set up, use "Forgot password" instead.',
      );
    }

    const { error: updateError } =
      await this.clients.admin.auth.admin.updateUserById(linkData.user.id, {
        password: newPassword,
      });

    if (updateError) {
      this.logger.warn(
        `Supabase updateUserById failed: ${updateError.code ?? 'no code'}`,
      );
      throw new BadRequestException(PASSWORD_UPDATE_FAILED_MESSAGE);
    }

    await this.prisma.user.update({
      where: { id: userId },
      data: { supabaseAuthId: linkData.user.id },
    });
  }
}
