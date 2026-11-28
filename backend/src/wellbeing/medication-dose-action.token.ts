import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHmac, randomUUID } from 'crypto';
import { DATE_KEY_PATTERN, toDateKey } from '../common/date-key.util';
import { MS_PER_MINUTE, MS_PER_SECOND } from '../common/time.constants';
import {
  MAX_CONSUMED_DOSE_ACTION_TOKENS,
  MEDICATION_DOSE_ACTION_KEY_LABEL,
  MEDICATION_DOSE_ACTION_PURPOSE,
  MEDICATION_REMINDER_WINDOW_MINUTES,
  MINUTES_PER_DAY,
} from './wellbeing.constants';

const DOSE_ACTION_ALGORITHM = 'HS256';
const DOSE_ACTION_TTL_SECONDS =
  (MEDICATION_REMINDER_WINDOW_MINUTES * MS_PER_MINUTE) / MS_PER_SECOND;

/** The intake the token refers to. */
export interface DoseActionTarget {
  userId: string;
  medicationId: string;
  date: Date;
  slotMinutes: number;
}

/** Already validated claims of a "Tomei" token. */
export interface DoseActionClaims {
  userId: string;
  medicationId: string;
  dateKey: string;
  slotMinutes: number;
  jti: string;
  /** Expiry in seconds (epoch), as in JWT. */
  exp: number;
}

interface RawDoseActionPayload {
  sub?: unknown;
  mid?: unknown;
  date?: unknown;
  slot?: unknown;
  purpose?: unknown;
  jti?: unknown;
  exp?: unknown;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/**
 * Token of the "Tomei" (taken) button of the medication notifications.
 *
 * - Signed (HS256) with a secret DERIVED from JWT_SECRET with its own
 *   label: never accepted as a session (JwtStrategy uses JWT_SECRET
 *   directly) nor as an email/2FA link, and none of those is valid here.
 * - Claims: owner (sub), medication (mid), day (date) and time (slot) of ONE
 *   intake, fixed purpose and unique jti. Expires with the push itself.
 * - Single use per process: the jti stays in memory until it expires. A second
 *   call does not write again (see MedicationsService.takeDoseFromAction).
 */
@Injectable()
export class MedicationDoseActionTokenService {
  // No dependencies: the secret comes from the environment, as in the other derived
  // tokens (password-link, email verification).
  private readonly jwt = new JwtService();
  // jti -> exp (ms). Map keeps insertion order: the oldest leaves first.
  private readonly consumed = new Map<string, number>();

  private signingSecret(): string {
    const base = process.env.JWT_SECRET;
    if (!base) throw new Error('JWT_SECRET is not defined.');
    return createHmac('sha256', base)
      .update(MEDICATION_DOSE_ACTION_KEY_LABEL)
      .digest('hex');
  }

  issue(target: DoseActionTarget): string {
    return this.jwt.sign(
      {
        sub: target.userId,
        mid: target.medicationId,
        date: toDateKey(target.date),
        slot: target.slotMinutes,
        purpose: MEDICATION_DOSE_ACTION_PURPOSE,
      },
      {
        secret: this.signingSecret(),
        algorithm: DOSE_ACTION_ALGORITHM,
        expiresIn: DOSE_ACTION_TTL_SECONDS,
        jwtid: randomUUID(),
      },
    );
  }

  /** Validated claims, or null (signature, expiry, purpose or shape). */
  verify(token: string): DoseActionClaims | null {
    let raw: RawDoseActionPayload;
    try {
      raw = this.jwt.verify<RawDoseActionPayload & object>(token, {
        secret: this.signingSecret(),
        algorithms: [DOSE_ACTION_ALGORITHM],
      });
    } catch {
      return null;
    }
    const { sub, mid, date, slot, purpose, jti, exp } = raw;
    if (
      purpose !== MEDICATION_DOSE_ACTION_PURPOSE ||
      !isNonEmptyString(sub) ||
      !isNonEmptyString(mid) ||
      !isNonEmptyString(jti) ||
      typeof date !== 'string' ||
      !DATE_KEY_PATTERN.test(date) ||
      typeof slot !== 'number' ||
      !Number.isInteger(slot) ||
      slot < 0 ||
      slot >= MINUTES_PER_DAY ||
      typeof exp !== 'number'
    ) {
      return null;
    }
    return {
      userId: sub,
      medicationId: mid,
      dateKey: date,
      slotMinutes: slot,
      jti,
      exp,
    };
  }

  /** Has this token already been used (and not yet expired)? */
  wasConsumed(claims: DoseActionClaims, now = Date.now()): boolean {
    const exp = this.consumed.get(claims.jti);
    return exp !== undefined && exp > now;
  }

  /** Marks the token as used until it expires. */
  markConsumed(claims: DoseActionClaims, now = Date.now()): void {
    this.prune(now);
    this.consumed.set(claims.jti, claims.exp * MS_PER_SECOND);
  }

  private prune(now: number): void {
    for (const [jti, exp] of this.consumed) {
      if (exp <= now) this.consumed.delete(jti);
    }
    // Still full: discards the oldest ones (they expire first).
    while (this.consumed.size >= MAX_CONSUMED_DOSE_ACTION_TOKENS) {
      const oldest = this.consumed.keys().next();
      if (oldest.done) break;
      this.consumed.delete(oldest.value);
    }
  }
}
