import { Injectable, Logger } from '@nestjs/common';
import { FinanceEntryKind, UserStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from '../push/push.service';
import type { PushMessageKey } from '../push/push-messages';
import { addUtcDays, getLisbonNow, toDateKey } from '../common/date-key.util';
import {
  BUDGET_ALERT_OVER_PCT,
  BUDGET_ALERT_WARN_PCT,
  LEISURE_CATEGORY,
  PERCENT_SCALE,
} from '../finance/finance.constants';
import { overlappingEntriesWhere } from '../finance/finance.service';
import { scheduleInRange } from '../finance/finance-schedule.util';
import {
  isInMoneyReminderWindow,
  MONEY_REMINDER_USER_BATCH_SIZE,
} from './money-reminders.service';
import { SentNotificationService } from './sent-notification.service';
import {
  SENT_NOTIFICATION_KIND,
  type SentNotificationKind,
} from './sent-notification.constants';

const FINANCE_PATH = '/finance';
const MONTH_KEY_LENGTH = 'YYYY-MM'.length;
const KEY_SEPARATOR = '|';

type BudgetScope = 'total' | 'leisure';
type BudgetLevel = 'warn' | 'over';

// Durable marker kind per limit and per level (period = month).
const KINDS: Record<BudgetScope, Record<BudgetLevel, SentNotificationKind>> = {
  total: {
    warn: SENT_NOTIFICATION_KIND.BUDGET_TOTAL_WARN,
    over: SENT_NOTIFICATION_KIND.BUDGET_TOTAL_OVER,
  },
  leisure: {
    warn: SENT_NOTIFICATION_KIND.BUDGET_LEISURE_WARN,
    over: SENT_NOTIFICATION_KIND.BUDGET_LEISURE_OVER,
  },
};

// Text per limit and per level (no amounts or percentages on the lock
// screen).
const PUSH_KEYS: Record<BudgetScope, Record<BudgetLevel, PushMessageKey>> = {
  total: { warn: 'budgetWarn', over: 'budgetOver' },
  leisure: { warn: 'leisureBudgetWarn', over: 'leisureBudgetOver' },
};

interface CandidateUser {
  id: string;
  quietHoursStart: number | null;
  quietHoursEnd: number | null;
  financeSettings: {
    monthlyBudgetCents: number | null;
    leisureBudgetCents: number | null;
  } | null;
}

interface Limit {
  scope: BudgetScope;
  cents: number;
}

/**
 * Budget alert: when the REAL expenses of the month (Lisbon) reach
 * BUDGET_ALERT_WARN_PCT and then BUDGET_ALERT_OVER_PCT of the monthly limit (or
 * of the leisure limit), one push per limit and per level and per month. If both
 * levels are crossed before the first notification, only the higher one is sent.
 *
 * - Only counts expenses up to today (inclusive): future occurrences of repeating
 *   rules do not count; debts (isOwed) are not expenses.
 * - Users without push devices, without a limit set or banned do not even enter the
 *   query; quiet hours and the 09:00-20:00 window (Lisbon) are respected.
 * - Batched queries per page of users (1 for users + 1 for entries).
 * - Durable monthly dedupe in SentNotification (one kind per limit and level,
 *   period = month), survives restarts. Only marked when some
 *   device received it.
 */
@Injectable()
export class BudgetAlertRemindersService {
  private readonly logger = new Logger(BudgetAlertRemindersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pushService: PushService,
    private readonly sentNotifications: SentNotificationService,
  ) {}

  /** Users notified in this run. */
  async sendReminders(): Promise<number> {
    const { today, nowMinutes } = getLisbonNow();
    if (!isInMoneyReminderWindow(nowMinutes)) return 0;
    const month = toDateKey(today).slice(0, MONTH_KEY_LENGTH);

    let sent = 0;
    let cursor: string | undefined;
    for (;;) {
      // Pages by `id > last id` (see MoneyRemindersService).
      const users = await this.prisma.user.findMany({
        where: {
          status: { not: UserStatus.BANNED },
          pushSubscriptions: { some: {} },
          financeSettings: {
            is: {
              OR: [
                { monthlyBudgetCents: { not: null } },
                { leisureBudgetCents: { not: null } },
              ],
            },
          },
          ...(cursor ? { id: { gt: cursor } } : {}),
        },
        select: {
          id: true,
          quietHoursStart: true,
          quietHoursEnd: true,
          financeSettings: {
            select: { monthlyBudgetCents: true, leisureBudgetCents: true },
          },
        },
        orderBy: { id: 'asc' },
        take: MONEY_REMINDER_USER_BATCH_SIZE,
      });
      try {
        sent += await this.processPage(users, today, month, nowMinutes);
      } catch (err) {
        // A failing page must not abort the following ones. Log only the name.
        this.logger.error(
          `Budget alert: a page failed (${
            err instanceof Error ? err.name : 'erro'
          })`,
        );
      }
      if (users.length < MONEY_REMINDER_USER_BATCH_SIZE) break;
      cursor = users[users.length - 1].id;
    }
    if (sent > 0) {
      this.logger.log(`Budget alert: ${sent} users notified`);
    }
    return sent;
  }

  private async processPage(
    users: CandidateUser[],
    today: Date,
    month: string,
    nowMinutes: number,
  ): Promise<number> {
    const awake = users.filter((u) => !this.isQuietHour(u, nowMinutes));
    if (awake.length === 0) return 0;
    // 1 query per kind (4 per page): durable markers of this month.
    const claimed = await this.claimedKeys(
      awake.map((u) => u.id),
      month,
    );
    const limitsByUser = new Map<string, Limit[]>();
    for (const user of awake) {
      const limits = this.limitsOf(user).filter(
        (l) => !claimed.has(this.keyOf(user.id, l.scope, 'over')),
      );
      if (limits.length > 0) limitsByUser.set(user.id, limits);
    }
    if (limitsByUser.size === 0) return 0;

    const monthStart = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1),
    );
    const tomorrow = addUtcDays(today, 1);
    // 1 query for the whole page: real expenses (not debts) that may have
    // occurrences this month.
    const entries = await this.prisma.financeEntry.findMany({
      where: {
        ...overlappingEntriesWhere(
          { in: [...limitsByUser.keys()] },
          monthStart,
          tomorrow,
        ),
        kind: FinanceEntryKind.EXPENSE,
        isOwed: false,
      },
      select: {
        userId: true,
        category: true,
        amountCents: true,
        date: true,
        recurring: true,
        frequency: true,
        payDayRule: true,
        payDay: true,
        endDate: true,
        skipFirstOccurrences: true,
        paidInArrearsMonths: true,
      },
    });

    // [monthStart, tomorrow) = up to today inclusive; the future is left out.
    const spent = new Map<string, { total: number; leisure: number }>();
    for (const entry of entries) {
      let cents = 0;
      for (const occ of scheduleInRange(entry, monthStart, tomorrow)) {
        cents += occ.amountCents;
      }
      if (cents === 0) continue;
      const sums = spent.get(entry.userId) ?? { total: 0, leisure: 0 };
      sums.total += cents;
      if (entry.category === LEISURE_CATEGORY) sums.leisure += cents;
      spent.set(entry.userId, sums);
    }

    let sent = 0;
    for (const [userId, limits] of limitsByUser) {
      const sums = spent.get(userId);
      if (!sums) continue;
      let delivered = false;
      for (const limit of limits) {
        const level = this.levelOf(sums[limit.scope], limit.cents);
        if (!level) continue;
        if (claimed.has(this.keyOf(userId, limit.scope, level))) continue;
        // Marked BEFORE sending: an overlapping run already skips it (the claim
        // fails). Passing "over" also covers "warn" (never notifies the lower
        // level after the higher one).
        const kind = KINDS[limit.scope][level];
        if (!(await this.sentNotifications.claim(userId, kind, month))) {
          continue;
        }
        const added: SentNotificationKind[] = [kind];
        if (level === 'over') {
          const warnKind = KINDS[limit.scope].warn;
          if (await this.sentNotifications.claim(userId, warnKind, month)) {
            added.push(warnKind);
          }
        }
        let count = 0;
        try {
          count = await this.pushService.notifyUser(
            userId,
            PUSH_KEYS[limit.scope][level],
            { url: FINANCE_PATH },
          );
        } finally {
          // No device received it: unmarks only what was marked here,
          // tries again in the next run.
          if (count === 0) {
            for (const addedKind of added) {
              await this.sentNotifications.release(userId, addedKind, month);
            }
          }
        }
        if (count > 0) delivered = true;
      }
      if (delivered) sent += 1;
    }
    return sent;
  }

  private limitsOf(user: CandidateUser): Limit[] {
    const settings = user.financeSettings;
    const limits: Limit[] = [];
    // Limit 0 is not a budget (avoids notifying at the very first cent).
    if (settings?.monthlyBudgetCents && settings.monthlyBudgetCents > 0) {
      limits.push({ scope: 'total', cents: settings.monthlyBudgetCents });
    }
    if (settings?.leisureBudgetCents && settings.leisureBudgetCents > 0) {
      limits.push({ scope: 'leisure', cents: settings.leisureBudgetCents });
    }
    return limits;
  }

  /** Highest level reached (integers: no rounding errors). */
  private levelOf(spentCents: number, limitCents: number): BudgetLevel | null {
    const scaled = spentCents * PERCENT_SCALE;
    if (scaled >= limitCents * BUDGET_ALERT_OVER_PCT) return 'over';
    if (scaled >= limitCents * BUDGET_ALERT_WARN_PCT) return 'warn';
    return null;
  }

  /** `userId|kind` keys of the markers of this month, for the given users. */
  private async claimedKeys(
    userIds: string[],
    month: string,
  ): Promise<Set<string>> {
    const kinds = Object.values(KINDS).flatMap((byLevel) =>
      Object.values(byLevel),
    );
    const sets = await Promise.all(
      kinds.map((kind) =>
        this.sentNotifications.claimedUserIds(userIds, kind, month),
      ),
    );
    const keys = new Set<string>();
    kinds.forEach((kind, i) => {
      for (const userId of sets[i])
        keys.add(`${userId}${KEY_SEPARATOR}${kind}`);
    });
    return keys;
  }

  private keyOf(userId: string, scope: BudgetScope, level: BudgetLevel) {
    return `${userId}${KEY_SEPARATOR}${KINDS[scope][level]}`;
  }

  private isQuietHour(user: CandidateUser, nowMinutes: number): boolean {
    const { quietHoursStart: start, quietHoursEnd: end } = user;
    if (start === null || end === null || start === end) return false;
    return start < end
      ? nowMinutes >= start && nowMinutes < end
      : nowMinutes >= start || nowMinutes < end;
  }
}
