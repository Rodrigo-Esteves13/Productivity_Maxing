import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHmac } from 'crypto';
import type { User } from '@prisma/client';
import { UserStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { MailService } from '../../mail/mail.service';
import { getFrontendUrl } from '../../config/app.config';

// Short: the link only serves to choose the password, whoever requests it asks
// again if it expires (signup or "forgot password").
const LINK_TOKEN_TTL = '30m';
// Same limit as the verification resend: does not let signup be used to flood
// someone's mailbox.
const LINK_RESEND_COOLDOWN_MS = 60_000;
const COOLDOWN_PRUNE_THRESHOLD = 500;

interface PasswordLinkPayload {
  sub: string;
  email: string;
  purpose: 'link-password';
  iat?: number;
  exp?: number;
}

export const INVALID_PASSWORD_LINK_CODE = 'INVALID_PASSWORD_LINK' as const;

// "Add password" to an account that does not have one yet (created only by Google,
// GitHub or Discord) without an open session: signup with an email that already has
// an account, or "forgot password" on an OAuth-only account.
//
// The email sent to the owner's inbox is the proof that the email is theirs
// (SCR-002, see password-link.policy.ts). The password is chosen on the link page,
// never the one that came in the signup request: otherwise an attacker would fire
// the email with THEIR password and the victim would only need to click.
//
// The token stops being valid as soon as the account has a password
// (supabaseAuthId), so it only works once.
@Injectable()
export class PasswordLinkService {
  private readonly logger = new Logger(PasswordLinkService.name);
  private readonly lastSentAt = new Map<string, number>();

  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private mailService: MailService,
  ) {}

  /** Does this account still have no password linked? */
  canLink(user: Pick<User, 'supabaseAuthId'>): boolean {
    return user.supabaseAuthId === null;
  }

  // Secret derived from JWT_SECRET with its own label (same rule as
  // EmailVerificationService): this token is never accepted as a session or as a
  // verification link, and vice versa.
  private signingSecret(): string {
    const base = process.env.JWT_SECRET;
    if (!base) throw new Error('JWT_SECRET is not defined.');
    return createHmac('sha256', base).update('password-link-v1').digest('hex');
  }

  /** Sends the link. Never throws (see MailService); respects the cooldown. */
  async send(
    user: Pick<User, 'id' | 'email' | 'supabaseAuthId' | 'status'>,
  ): Promise<void> {
    if (!this.canLink(user) || user.status === UserStatus.BANNED) return;

    const last = this.lastSentAt.get(user.id) ?? 0;
    if (Date.now() - last < LINK_RESEND_COOLDOWN_MS) return;
    this.lastSentAt.set(user.id, Date.now());
    this.pruneCooldowns();

    const payload: PasswordLinkPayload = {
      sub: user.id,
      email: user.email,
      purpose: 'link-password',
    };
    const token = this.jwtService.sign(payload, {
      secret: this.signingSecret(),
      expiresIn: LINK_TOKEN_TTL,
    });
    const link = `${getFrontendUrl()}/set-password?token=${encodeURIComponent(token)}`;
    await this.mailService.sendPasswordLinkEmail(user.email, link);
    this.logger.log(`Link to add a password sent: user ${user.id}`);
  }

  /**
   * Validates the token and returns the account, which still has to be without a
   * password. The caller (PasswordAuthService) creates the credential.
   */
  async consume(token: string): Promise<User> {
    let payload: PasswordLinkPayload;
    try {
      payload = this.jwtService.verify<PasswordLinkPayload>(token, {
        secret: this.signingSecret(),
      });
    } catch {
      throw this.invalidTokenError();
    }
    if (payload.purpose !== 'link-password') throw this.invalidTokenError();

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
    });
    // The email has to be the same one it was issued for, and the account is still
    // without a password (an already used link stops being valid).
    if (!user || user.email !== payload.email || !this.canLink(user)) {
      throw this.invalidTokenError();
    }
    return user;
  }

  private invalidTokenError(): BadRequestException {
    return new BadRequestException({
      code: INVALID_PASSWORD_LINK_CODE,
      message: 'This link is invalid or has expired. Request a new one.',
    });
  }

  private pruneCooldowns(): void {
    if (this.lastSentAt.size < COOLDOWN_PRUNE_THRESHOLD) return;
    const cutoff = Date.now() - LINK_RESEND_COOLDOWN_MS;
    for (const [userId, at] of this.lastSentAt) {
      if (at < cutoff) this.lastSentAt.delete(userId);
    }
  }
}
