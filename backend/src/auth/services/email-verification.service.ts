import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHmac } from 'crypto';
import type { User } from '@prisma/client';
import { UserStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { MailService } from '../../mail/mail.service';
import {
  getFrontendUrl,
  isEmailVerificationRequired,
} from '../../config/app.config';
import { SupabaseClientsService } from './supabase-clients.service';
import { runInBackground } from '../../common/background.util';
import { MS_PER_MINUTE } from '../../common/time.constants';

const VERIFY_TOKEN_TTL = '24h';
// Does not resend to the same user more than once per minute (avoids using the
// endpoint to flood someone's mailbox). Also used by the forgot-password cooldown
// (PasswordAuthService).
export const RESEND_COOLDOWN_MS = MS_PER_MINUTE;
// From this size on, each send clears the entries already past the cooldown.
export const COOLDOWN_PRUNE_THRESHOLD = 500;

interface VerifyEmailPayload {
  sub: string;
  email: string;
  purpose: 'verify-email';
  iat?: number;
  exp?: number;
}

export const EMAIL_NOT_VERIFIED_CODE = 'EMAIL_NOT_VERIFIED' as const;

// Email verification of email+password accounts.
//
// EVERYTHING stays off while REQUIRE_EMAIL_VERIFICATION is not true (see
// config/app.config.ts): no email is sent at signup and login blocks nobody. The
// /auth/verify-email and /auth/resend-verification endpoints always exist but are
// only called by the frontend when the backend answers that verification is
// required.
//
// The source of truth is User.emailVerifiedAt (our DB). On confirmation we also
// mark the email as confirmed in Supabase Auth (email_confirm), so that the
// Supabase dashboard reflects the real state.
@Injectable()
export class EmailVerificationService {
  private readonly logger = new Logger(EmailVerificationService.name);
  // Single instance assumption (S-34): this Map lives only in process memory. With
  // one instance on Render that is enough. With several, each has its own cooldown
  // (the limit multiplies by the number of instances) and a restart forgets
  // everything. If the app scales, move to Redis (SET with NX and PX) or to a
  // lastVerificationSentAt column on User. The same applies to the forgot-password
  // cooldown, the API key failures and 2FA.
  private readonly lastSentAt = new Map<string, number>();

  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private mailService: MailService,
    private clients: SupabaseClientsService,
  ) {}

  isRequired(): boolean {
    return isEmailVerificationRequired();
  }

  /** Does this account have to verify the email before signing in? */
  needsVerification(user: Pick<User, 'emailVerifiedAt'>): boolean {
    return this.isRequired() && user.emailVerifiedAt === null;
  }

  // Secret DERIVED from JWT_SECRET (HMAC with a fixed label), never JWT_SECRET
  // itself: the verification token cannot be accepted as a session cookie (and vice
  // versa) just because they share the signing key.
  private signingSecret(): string {
    const base = process.env.JWT_SECRET;
    if (!base) throw new Error('JWT_SECRET is not defined.');
    return createHmac('sha256', base)
      .update('email-verification-v1')
      .digest('hex');
  }

  private createToken(user: Pick<User, 'id' | 'email'>): string {
    const payload: VerifyEmailPayload = {
      sub: user.id,
      email: user.email,
      purpose: 'verify-email',
    };
    return this.jwtService.sign(payload, {
      secret: this.signingSecret(),
      expiresIn: VERIFY_TOKEN_TTL,
    });
  }

  /** Sends the email with the link. Never throws (see MailService). */
  async sendVerificationEmail(
    user: Pick<User, 'id' | 'email'>,
  ): Promise<boolean> {
    const token = this.createToken(user);
    const link = `${getFrontendUrl()}/verify-email?token=${encodeURIComponent(token)}`;
    this.lastSentAt.set(user.id, Date.now());
    return this.mailService.sendEmailVerificationEmail(user.email, link);
  }

  /**
   * Resend on request ("Resend" button on the login/signup screen). The response
   * is always the same in the controller, whether the account exists or not.
   * Only resends for email+password accounts (supabaseAuthId) not yet verified.
   */
  async resend(email: string): Promise<void> {
    const user = await this.prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
    });
    if (
      !user ||
      user.emailVerifiedAt !== null ||
      !user.supabaseAuthId ||
      user.status === UserStatus.BANNED
    ) {
      return;
    }

    const last = this.lastSentAt.get(user.id) ?? 0;
    if (Date.now() - last < RESEND_COOLDOWN_MS) return;

    runInBackground(
      this.sendVerificationEmail(user),
      this.logger,
      'Verification email',
    );
    this.pruneCooldowns();
  }

  /**
   * Validates the link token and marks the email as verified. Idempotent:
   * clicking the same link twice (or opening an already verified link) returns
   * success instead of an error.
   */
  async verify(token: string): Promise<{ email: string }> {
    let payload: VerifyEmailPayload;
    try {
      payload = this.jwtService.verify<VerifyEmailPayload>(token, {
        secret: this.signingSecret(),
      });
    } catch {
      throw this.invalidTokenError();
    }
    if (payload.purpose !== 'verify-email') throw this.invalidTokenError();

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
    });
    // The email has to be the same one it was issued for (if the account email
    // changed, old links would stop being valid).
    if (!user || user.email !== payload.email) throw this.invalidTokenError();

    if (user.emailVerifiedAt === null) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { emailVerifiedAt: new Date() },
      });
      this.logger.log(`Email verificado: user ${user.id}`);
    }

    // Mirrors into Supabase Auth. Best-effort: our DB is already the source of truth,
    // a failure here must never undo the verification.
    if (user.supabaseAuthId) {
      try {
        const { error } = await this.clients.admin.auth.admin.updateUserById(
          user.supabaseAuthId,
          { email_confirm: true },
        );
        if (error) {
          this.logger.warn(
            `Supabase email_confirm failed for ${user.id}: ${error.message}`,
          );
        }
      } catch (err) {
        this.logger.warn(
          `Supabase email_confirm failed for ${user.id}: ${String(err)}`,
        );
      }
    }

    return { email: user.email };
  }

  private invalidTokenError(): BadRequestException {
    return new BadRequestException({
      code: 'INVALID_VERIFICATION_TOKEN',
      message:
        'This verification link is invalid or has expired. Request a new one.',
    });
  }

  private pruneCooldowns(): void {
    if (this.lastSentAt.size < COOLDOWN_PRUNE_THRESHOLD) return;
    const cutoff = Date.now() - RESEND_COOLDOWN_MS;
    for (const [userId, at] of this.lastSentAt) {
      if (at < cutoff) this.lastSentAt.delete(userId);
    }
  }
}
