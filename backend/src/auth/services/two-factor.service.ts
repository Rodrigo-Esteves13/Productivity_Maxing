import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, createHmac, randomBytes, randomUUID } from 'crypto';
import { SecurityEventType, type User } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { decryptToken, encryptToken } from '../../crypto/token-cipher';
import { isTwoFactorEnabled } from '../../config/app.config';
import { MS_PER_MINUTE, MS_PER_SECOND } from '../../common/time.constants';
import { SecurityLogsService } from '../../security-logs/security-logs.service';
import { AccountGuardService } from './account-guard.service';
import { buildOtpauthUri, generateTotpSecret, verifyTotp } from './totp.util';

const ISSUER = 'Productivity Maxing';
const CHALLENGE_TTL_MS = 5 * MS_PER_MINUTE;
const RECOVERY_CODE_COUNT = 10;
// Consecutive failures allowed before locking the user for a few minutes (besides
// the per-IP @Throttle): 6 digits = 1M combinations, 5 attempts per 5 min window
// makes guessing unfeasible.
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MS = 5 * MS_PER_MINUTE;
// Attempts per login challenge (S-10). Once exhausted, the challenge dies and the
// password is needed again: without this, the per-account lock only held for 5
// minutes and the same challenge became valid again.
export const MAX_CHALLENGE_ATTEMPTS = 5;
// Ceiling of tracked challenges in memory (each lives at most CHALLENGE_TTL_MS).
// When full, forgets the oldest ones.
const MAX_TRACKED_CHALLENGES = 10_000;
// SecurityLog row when a challenge is burned. The service does not see the request;
// the controller may pass ip/userAgent in completeLogin.
const CHALLENGE_LOG_METHOD = 'POST';
const CHALLENGE_LOG_PATH = '/auth/2fa/login';
const CHALLENGE_EXPIRED_MESSAGE = 'Login expired. Please sign in again.';

interface ChallengePayload {
  sub: string;
  purpose: '2fa-login';
  // Challenge id (jti claim). Old tokens without jti count by userId.
  jti?: string;
  exp?: number;
}

interface ChallengeAttempts {
  count: number;
  expiresAt: number;
}

// Request data for the SecurityLog (optional: the service works without it).
export interface TwoFactorClientInfo {
  ip?: string | null;
  userAgent?: string | null;
}

export interface TwoFactorStatus {
  // Backend flag: false => hide everything in the frontend.
  available: boolean;
  enabled: boolean;
  recoveryCodesLeft: number;
}

// Own TOTP 2FA (covers email+password AND OAuth, unlike the Supabase MFA, which
// would only protect Supabase sessions - the app uses its own JWT cookies).
// Everything behind TWO_FACTOR_ENABLED (see config/app.config.ts).
@Injectable()
export class TwoFactorService {
  private readonly failures = new Map<
    string,
    { count: number; lockedUntil: number }
  >();
  // Attempts per challenge (jti), in memory of this instance (see S-34).
  private readonly challengeAttempts = new Map<string, ChallengeAttempts>();

  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private accountGuard: AccountGuardService,
    private securityLogs: SecurityLogsService,
  ) {}

  isFeatureOn(): boolean {
    return isTwoFactorEnabled();
  }

  /** Does this account have to give a code before getting a session? */
  requiresChallenge(user: Pick<User, 'twoFactorEnabledAt'>): boolean {
    return this.isFeatureOn() && user.twoFactorEnabledAt !== null;
  }

  private assertFeatureOn(): void {
    // 404 (not 403): with the flag off the feature "does not exist".
    if (!this.isFeatureOn()) throw new NotFoundException();
  }

  // Secret derived from JWT_SECRET: the challenge token can never count as a session
  // cookie (nor the other way round).
  private challengeSecret(): string {
    const base = process.env.JWT_SECRET;
    if (!base) throw new Error('JWT_SECRET is not defined.');
    return createHmac('sha256', base)
      .update('two-factor-login-v1')
      .digest('hex');
  }

  createChallengeToken(user: Pick<User, 'id'>): string {
    const payload: ChallengePayload = { sub: user.id, purpose: '2fa-login' };
    return this.jwtService.sign(payload, {
      secret: this.challengeSecret(),
      expiresIn: CHALLENGE_TTL_MS / MS_PER_SECOND,
      jwtid: randomUUID(),
    });
  }

  // ------------------------------------------------------------- login

  /** Second login step: challenge token + code -> the User. */
  async completeLogin(
    token: string,
    code: string,
    client: TwoFactorClientInfo = {},
  ): Promise<User> {
    this.assertFeatureOn();
    let payload: ChallengePayload;
    try {
      payload = this.jwtService.verify<ChallengePayload>(token, {
        secret: this.challengeSecret(),
      });
    } catch {
      throw new UnauthorizedException(CHALLENGE_EXPIRED_MESSAGE);
    }
    if (payload.purpose !== '2fa-login') throw new UnauthorizedException();

    // Counts the attempt BEFORE any await: parallel requests with the same challenge do
    // not all pass the ceiling before the first failure.
    const challengeKey = payload.jti ?? `user:${payload.sub}`;
    if (!this.reserveChallengeAttempt(challengeKey, payload.exp)) {
      throw new UnauthorizedException(CHALLENGE_EXPIRED_MESSAGE);
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
    });
    if (!user || user.twoFactorEnabledAt === null) {
      throw new UnauthorizedException();
    }
    this.accountGuard.assertAccountIsUsable(user);

    const ok = await this.checkCode(user, code);
    if (ok) {
      this.challengeAttempts.delete(challengeKey);
      return user;
    }
    if (this.isChallengeExhausted(challengeKey)) {
      await this.recordChallengeBurned(user.id, client);
      throw new UnauthorizedException(CHALLENGE_EXPIRED_MESSAGE);
    }
    throw new UnauthorizedException('Invalid code.');
  }

  /**
   * Spends one attempt of the challenge. false = no attempts left (the challenge
   * is burned until it expires).
   */
  private reserveChallengeAttempt(key: string, exp?: number): boolean {
    const now = Date.now();
    const existing = this.challengeAttempts.get(key);
    const entry =
      existing && existing.expiresAt > now
        ? existing
        : {
            count: 0,
            expiresAt: exp ? exp * MS_PER_SECOND : now + CHALLENGE_TTL_MS,
          };
    if (entry.count >= MAX_CHALLENGE_ATTEMPTS) return false;
    entry.count += 1;
    this.challengeAttempts.set(key, entry);
    this.pruneChallenges(now);
    return true;
  }

  private isChallengeExhausted(key: string): boolean {
    const entry = this.challengeAttempts.get(key);
    return entry !== undefined && entry.count >= MAX_CHALLENGE_ATTEMPTS;
  }

  // Same record as the throttler (RATE_LIMIT_EXCEEDED): no new enum in the schema.
  // Shows up in the user's own security activity export.
  private recordChallengeBurned(
    userId: string,
    client: TwoFactorClientInfo,
  ): Promise<void> {
    return this.securityLogs.recordEvent({
      type: SecurityEventType.RATE_LIMIT_EXCEEDED,
      ip: client.ip ?? '',
      method: CHALLENGE_LOG_METHOD,
      path: CHALLENGE_LOG_PATH,
      userAgent: client.userAgent ?? null,
      userId,
    });
  }

  private pruneChallenges(now: number): void {
    if (this.challengeAttempts.size <= MAX_TRACKED_CHALLENGES) return;
    for (const [key, entry] of this.challengeAttempts) {
      if (entry.expiresAt <= now) this.challengeAttempts.delete(key);
    }
    for (const key of this.challengeAttempts.keys()) {
      if (this.challengeAttempts.size <= MAX_TRACKED_CHALLENGES) return;
      this.challengeAttempts.delete(key);
    }
  }

  // ---------------------------------------------------------- management

  async getStatus(userId: string): Promise<TwoFactorStatus> {
    if (!this.isFeatureOn()) {
      return { available: false, enabled: false, recoveryCodesLeft: 0 };
    }
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { twoFactorEnabledAt: true, twoFactorRecoveryHashes: true },
    });
    return {
      available: true,
      enabled: user.twoFactorEnabledAt !== null,
      recoveryCodesLeft: user.twoFactorRecoveryHashes.length,
    };
  }

  /** Step 1: generates a secret (still inactive) and returns what the QR needs. */
  async beginSetup(userId: string) {
    this.assertFeatureOn();
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
    });
    if (user.twoFactorEnabledAt !== null) {
      throw new ConflictException('Two-factor authentication is already on.');
    }
    const secret = generateTotpSecret();
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        twoFactorSecret: encryptToken(secret),
        twoFactorLastStep: null,
      },
    });
    return {
      secret,
      otpauthUri: buildOtpauthUri({
        secret,
        accountName: user.email,
        issuer: ISSUER,
      }),
    };
  }

  /** Step 2: the user proves the app generates correct codes; activates and gives the recovery codes (only this once). */
  async confirmSetup(userId: string, code: string) {
    this.assertFeatureOn();
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
    });
    if (user.twoFactorEnabledAt !== null) {
      throw new ConflictException('Two-factor authentication is already on.');
    }
    if (!user.twoFactorSecret) {
      throw new BadRequestException('Start the setup first.');
    }
    this.assertNotLocked(userId);
    const step = verifyTotp(decryptToken(user.twoFactorSecret), code.trim());
    if (step === null) {
      this.registerFailure(userId);
      throw new BadRequestException(
        'Invalid code. Check the app and try again.',
      );
    }
    this.failures.delete(userId);

    const recoveryCodes = this.generateRecoveryCodes();
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        twoFactorEnabledAt: new Date(),
        twoFactorLastStep: step,
        twoFactorRecoveryHashes: recoveryCodes.map((c) => this.hashRecovery(c)),
      },
    });
    return { recoveryCodes };
  }

  /** Turns it off (asks for a valid code, from the app or a recovery one). */
  async disable(userId: string, code: string): Promise<void> {
    this.assertFeatureOn();
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
    });
    if (user.twoFactorEnabledAt === null) return;
    const ok = await this.checkCode(user, code);
    if (!ok) throw new BadRequestException('Invalid code.');
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        twoFactorSecret: null,
        twoFactorEnabledAt: null,
        twoFactorRecoveryHashes: [],
        twoFactorLastStep: null,
      },
    });
  }

  // ----------------------------------------------------------- interno

  /** App code (no reuse) or recovery code (gets spent). */
  private async checkCode(user: User, rawCode: string): Promise<boolean> {
    this.assertNotLocked(user.id);
    const code = rawCode.trim();

    if (/^\d{6}$/.test(code) && user.twoFactorSecret) {
      const step = verifyTotp(decryptToken(user.twoFactorSecret), code);
      if (
        step !== null &&
        (user.twoFactorLastStep === null || step > user.twoFactorLastStep)
      ) {
        await this.prisma.user.update({
          where: { id: user.id },
          data: { twoFactorLastStep: step },
        });
        this.failures.delete(user.id);
        return true;
      }
    } else {
      const hash = this.hashRecovery(code);
      if (user.twoFactorRecoveryHashes.includes(hash)) {
        // Spends the code; updateMany with the condition avoids using the same code in two
        // parallel requests.
        const remaining = user.twoFactorRecoveryHashes.filter(
          (h) => h !== hash,
        );
        const result = await this.prisma.user.updateMany({
          where: { id: user.id, twoFactorRecoveryHashes: { has: hash } },
          data: { twoFactorRecoveryHashes: remaining },
        });
        if (result.count === 1) {
          this.failures.delete(user.id);
          return true;
        }
      }
    }

    this.registerFailure(user.id);
    return false;
  }

  private generateRecoveryCodes(): string[] {
    return Array.from({ length: RECOVERY_CODE_COUNT }, () => {
      const hex = randomBytes(5).toString('hex');
      return `${hex.slice(0, 5)}-${hex.slice(5)}`;
    });
  }

  private hashRecovery(code: string): string {
    const normalized = code.toLowerCase().replace(/[^a-f0-9]/g, '');
    return createHash('sha256').update(normalized).digest('hex');
  }

  private assertNotLocked(userId: string): void {
    const entry = this.failures.get(userId);
    if (entry && entry.lockedUntil > Date.now()) {
      throw new HttpException(
        'Too many wrong codes. Try again in a few minutes.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private registerFailure(userId: string): void {
    const entry = this.failures.get(userId) ?? { count: 0, lockedUntil: 0 };
    entry.count += 1;
    if (entry.count >= MAX_FAILED_ATTEMPTS) {
      entry.count = 0;
      entry.lockedUntil = Date.now() + LOCK_MS;
    }
    this.failures.set(userId, entry);
  }
}
