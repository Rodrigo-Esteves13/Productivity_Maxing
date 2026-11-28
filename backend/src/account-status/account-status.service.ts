import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { UserStatus } from '@prisma/client';
import { MS_PER_DAY } from '../common/time.constants';

interface BlockInfo {
  status: UserStatus;
  suspendedUntil: Date | null;
}

// 3 appeals per restriction (counted since statusUpdatedAt, see
// getAppealAvailability). The cooldown below only comes into play between the 2nd
// and the 3rd; 1st->2nd has no wait beyond the normal "only after the previous one
// is resolved" (see AppealsService.create).
const MAX_APPEALS_PER_RESTRICTION = 3;
const BAN_APPEAL_COOLDOWN_MS = 7 * MS_PER_DAY; // 1 semana

export interface AppealAvailability {
  appealsUsed: number;
  maxAppeals: number;
  // null while there is no cooldown to count yet (0/1 appeals used, or
  // the limit already exhausted) or it has already passed, see appealsExhausted to
  // distinguish "no limit at all" from "limit reached".
  nextAppealAllowedAt: Date | null;
  appealsExhausted: boolean;
}

/**
 * Kept apart from UsersService (which lives in UsersModule, which already imports
 * AuthModule to reuse deleteAccount) on purpose: JwtStrategy
 * (in AuthModule) needs to check the account state on ALL
 * authenticated requests, and AuthModule importing UsersModule would close a
 * cycle (UsersModule -> AuthModule -> UsersModule). This service imports
 * neither of the two, so both modules can import it
 * without problems.
 *
 * Same caching rationale as BannedIpsService, but per account instead of
 * per IP: isBlocked() has to be synchronous and O(1), never a DB query
 * in the path of every request. Only SUSPENDED/BANNED accounts stay in the
 * cache (the overwhelming majority is ACTIVE).
 */
@Injectable()
export class AccountStatusService implements OnModuleInit {
  private readonly logger = new Logger(AccountStatusService.name);
  private cache = new Map<string, BlockInfo>();

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit() {
    const rows = await this.prisma.user.findMany({
      where: { status: { in: [UserStatus.SUSPENDED, UserStatus.BANNED] } },
      select: { id: true, status: true, suspendedUntil: true },
    });
    this.cache = new Map(
      rows.map((r) => [
        r.id,
        { status: r.status, suspendedUntil: r.suspendedUntil },
      ]),
    );
    this.logger.log(
      `Loaded ${this.cache.size} suspended/banned account(s) into the cache.`,
    );
  }

  /**
   * Called by JwtStrategy.validate() on every authenticated request.
   * A suspension whose date has already passed counts as "not blocked" here
   * even before the DB is corrected: reactivateIfExpired() writes
   * that to the DB asynchronously (fire-and-forget), so this path
   * never waits for an UPDATE.
   *
   * "code" follows the same pattern as MaintenanceGuard/MAINTENANCE_MODE: it is
   * what the axios interceptor in the frontend uses to show
   * AccountBlockedPage instead of simply logging the person out. See
   * AuthService.accountBlockedResponse() for the same code on the
   * login side (this cache has no statusReason/appealToken, the frontend
   * fetches those from GET /account-status/me, which already has the session/cookie).
   */
  isBlocked(userId: string): {
    blocked: boolean;
    code?: 'ACCOUNT_BLOCKED';
    message?: string;
  } {
    const info = this.cache.get(userId);
    if (!info) return { blocked: false };

    if (info.status === UserStatus.SUSPENDED) {
      if (info.suspendedUntil && info.suspendedUntil.getTime() <= Date.now()) {
        this.reactivateIfExpired(userId).catch((err) =>
          this.logger.warn(`Could not auto-reactivate ${userId}: ${err}`),
        );
        return { blocked: false };
      }
      return {
        blocked: true,
        code: 'ACCOUNT_BLOCKED',
        message: 'Your account is temporarily suspended.',
      };
    }

    return {
      blocked: true,
      code: 'ACCOUNT_BLOCKED',
      message: 'Your account has been banned.',
    };
  }

  private async reactivateIfExpired(userId: string): Promise<void> {
    // where status/suspendedUntil again inside the UPDATE itself, to
    // never reactivate by mistake an account whose state an admin has, in the
    // meantime, changed again (e.g. renewed suspension).
    const result = await this.prisma.user.updateMany({
      where: {
        id: userId,
        status: UserStatus.SUSPENDED,
        suspendedUntil: { lte: new Date() },
      },
      data: {
        status: UserStatus.ACTIVE,
        suspendedUntil: null,
        statusReason: null,
        statusUpdatedAt: new Date(),
        statusUpdatedByUserId: null,
      },
    });
    if (result.count > 0) {
      this.cache.delete(userId);
      this.logger.log(
        `Suspension of ${userId} expired - account reactivated automatically.`,
      );
    }
  }

  // Called by UsersService right after writing the new state to the
  // DB: the "immediate effect" of the ban/suspend cannot wait for a
  // restart or a periodic cache refresh.
  markBlocked(
    userId: string,
    status: Extract<UserStatus, 'SUSPENDED' | 'BANNED'>,
    suspendedUntil: Date | null,
  ): void {
    this.cache.set(userId, { status, suspendedUntil });
  }

  clearBlocked(userId: string): void {
    this.cache.delete(userId);
  }

  /**
   * Single source of this rule, used both by AppealsService.create()
   * (to refuse an appeal outside the window/limit) and by
   * AccountStatusController (so the blocked screen can show the count
   * and, if applicable, the date from which the 3rd appeal becomes
   * available). "account" comes from the caller because both the controller
   * and create() already need to fetch it for other reasons,
   * which avoids a second read of User here.
   */
  async getAppealAvailability(
    userId: string,
    account: {
      status: UserStatus;
      suspendedUntil: Date | null;
      statusUpdatedAt: Date | null;
    },
  ): Promise<AppealAvailability> {
    const restrictionStart = account.statusUpdatedAt ?? new Date(0);

    const appealsThisRestriction = await this.prisma.userAppeal.findMany({
      where: { userId, createdAt: { gte: restrictionStart } },
      orderBy: { createdAt: 'asc' },
      select: { resolvedAt: true },
    });

    const appealsUsed = appealsThisRestriction.length;
    const appealsExhausted = appealsUsed >= MAX_APPEALS_PER_RESTRICTION;

    let nextAppealAllowedAt: Date | null = null;
    if (appealsUsed === 2 && !appealsExhausted) {
      const secondAppeal = appealsThisRestriction[1];
      // resolvedAt can only be missing here if a pending appeal already
      // existed, and in that case create() already blocks earlier for
      // another reason, so this never becomes visible.
      if (secondAppeal?.resolvedAt) {
        const cooldownMs =
          account.status === UserStatus.BANNED
            ? BAN_APPEAL_COOLDOWN_MS
            : account.suspendedUntil
              ? (account.suspendedUntil.getTime() -
                  restrictionStart.getTime()) /
                2
              : BAN_APPEAL_COOLDOWN_MS;
        nextAppealAllowedAt = new Date(
          secondAppeal.resolvedAt.getTime() + cooldownMs,
        );
      }
    }

    return {
      appealsUsed,
      maxAppeals: MAX_APPEALS_PER_RESTRICTION,
      nextAppealAllowedAt,
      appealsExhausted,
    };
  }

  /**
   * Account state of the requester (blocked screen). Only reads data of the
   * userId itself. The appealAvailability calculation only runs for restricted accounts:
   * the overwhelming majority of requests are from ACTIVE accounts.
   */
  async getMyStatus(userId: string) {
    const [account, latestAppeal] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: {
          status: true,
          suspendedUntil: true,
          statusReason: true,
          statusUpdatedAt: true,
        },
      }),
      this.prisma.userAppeal.findFirst({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          createdAt: true,
          resolution: true,
          resolutionNote: true,
          resolvedAt: true,
        },
      }),
    ]);

    const appealAvailability =
      account.status === UserStatus.ACTIVE
        ? null
        : await this.getAppealAvailability(userId, account);

    return { ...account, appeal: latestAppeal, appealAvailability };
  }
}
