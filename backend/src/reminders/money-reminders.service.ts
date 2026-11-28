import { Injectable, Logger } from '@nestjs/common';
import { FinanceEntryKind, UserStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from '../push/push.service';
import { addUtcDays, getLisbonNow, toDateKey } from '../common/date-key.util';
import { MINUTES_PER_HOUR } from '../common/time.constants';
import { SUBSCRIPTIONS_CATEGORY } from '../finance/finance.constants';
import { occurrencesInRange } from '../finance/finance-schedule.util';
import { SentNotificationService } from './sent-notification.service';
import { SENT_NOTIFICATION_KIND } from './sent-notification.constants';

const KIND = SENT_NOTIFICATION_KIND.MONEY_REMINDER;

// Send window (Lisbon time): daytime hours, never in the small hours. The external
// cron runs every 15 min (docs/adr/0006-external-cron-for-reminders.md),
// so there are several runs inside the window and a failed send is
// retried.
export const MONEY_REMINDER_WINDOW_START_MINUTES = 9 * MINUTES_PER_HOUR;
export const MONEY_REMINDER_WINDOW_END_MINUTES = 20 * MINUTES_PER_HOUR;
// Users processed per page (cursor by id, stable order).
export const MONEY_REMINDER_USER_BATCH_SIZE = 500;
// Overdue debts only notify again once a week (Monday;
// `today` is UTC midnight of the Lisbon day, getUTCDay() 1 = Monday).
export const MONEY_REMINDER_OVERDUE_WEEKDAY_UTC_INDEX = 1;
const FINANCE_PATH = '/finance';

/** 09:00-20:00 in Lisbon (`nowMinutes` = minutes since midnight). */
export function isInMoneyReminderWindow(nowMinutes: number): boolean {
  return (
    nowMinutes >= MONEY_REMINDER_WINDOW_START_MINUTES &&
    nowMinutes < MONEY_REMINDER_WINDOW_END_MINUTES
  );
}

interface CandidateUser {
  id: string;
  quietHoursStart: number | null;
  quietHoursEnd: number | null;
}

/**
 * Money notification: at most ONE push per user and per Lisbon day, which joins
 * two things (only a count in the text, never names or amounts on the lock
 * screen):
 * - subscriptions (recurring expense of the SUBSCRIPTIONS category) whose next
 *   occurrence is tomorrow;
 * - debts to receive (isOwed, receivedAt null) due tomorrow or overdue.
 *   Overdue ones only count on Mondays, so as not to nag.
 *
 * - Users without push devices do not even enter the query; neither do banned ones; user
 *   quiet hours are respected.
 * - Batched queries per page of users (2 per page), never per user.
 * - Durable daily dedupe in SentNotification (survives restarts). Only
 *   marked when some device received it.
 */
@Injectable()
export class MoneyRemindersService {
  private readonly logger = new Logger(MoneyRemindersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pushService: PushService,
    private readonly sentNotifications: SentNotificationService,
  ) {}

  // The clock comes from getLisbonNow() (Lisbon time).
  async sendReminders(): Promise<number> {
    const { today, nowMinutes } = getLisbonNow();
    if (!isInMoneyReminderWindow(nowMinutes)) return 0;
    const dayKey = toDateKey(today);

    let sent = 0;
    let cursor: string | undefined;
    for (;;) {
      // Pages by `id > last id` (see AbsenceLimitRemindersService).
      const users = await this.prisma.user.findMany({
        where: {
          status: { not: UserStatus.BANNED },
          pushSubscriptions: { some: {} },
          ...(cursor ? { id: { gt: cursor } } : {}),
        },
        select: { id: true, quietHoursStart: true, quietHoursEnd: true },
        orderBy: { id: 'asc' },
        take: MONEY_REMINDER_USER_BATCH_SIZE,
      });
      try {
        sent += await this.processPage(users, today, dayKey, nowMinutes);
      } catch (err) {
        // A failing page must not abort the following ones. Log only the name.
        this.logger.error(
          `Money reminder: a page failed (${
            err instanceof Error ? err.name : 'erro'
          })`,
        );
      }
      if (users.length < MONEY_REMINDER_USER_BATCH_SIZE) break;
      cursor = users[users.length - 1].id;
    }
    if (sent > 0) {
      this.logger.log(`Money reminder: ${sent} users notified`);
    }
    return sent;
  }

  private async processPage(
    users: CandidateUser[],
    today: Date,
    dayKey: string,
    nowMinutes: number,
  ): Promise<number> {
    const awake = users.filter((u) => !this.isQuietHour(u, nowMinutes));
    if (awake.length === 0) return 0;
    // 1 query: who was already notified today (durable marker).
    const notified = await this.sentNotifications.claimedUserIds(
      awake.map((u) => u.id),
      KIND,
      dayKey,
    );
    const pending = awake.filter((u) => !notified.has(u.id));
    if (pending.length === 0) return 0;

    const ids = pending.map((u) => u.id);
    const tomorrow = addUtcDays(today, 1);
    const dayAfter = addUtcDays(today, 2);
    const includeOverdue =
      today.getUTCDay() === MONEY_REMINDER_OVERDUE_WEEKDAY_UTC_INDEX;

    // 2 queries for the whole page.
    const [subscriptions, owed] = await Promise.all([
      this.prisma.financeEntry.findMany({
        where: {
          userId: { in: ids },
          kind: FinanceEntryKind.EXPENSE,
          category: SUBSCRIPTIONS_CATEGORY,
          isOwed: false,
          // Only the repeating ones that already started by tomorrow (the rule has no
          // occurrences before `date`) and have not ended yet.
          date: { lte: tomorrow },
          AND: [
            { OR: [{ recurring: true }, { frequency: { not: null } }] },
            { OR: [{ endDate: null }, { endDate: { gte: tomorrow } }] },
          ],
        },
        select: {
          userId: true,
          date: true,
          recurring: true,
          frequency: true,
          payDayRule: true,
          payDay: true,
          endDate: true,
          skipFirstOccurrences: true,
          paidInArrearsMonths: true,
        },
      }),
      this.prisma.financeEntry.findMany({
        where: {
          userId: { in: ids },
          isOwed: true,
          receivedAt: null,
          // Due tomorrow, or overdue (only included on Mondays).
          expectedDate: includeOverdue
            ? { lt: dayAfter }
            : { gte: tomorrow, lt: dayAfter },
        },
        select: { userId: true, expectedDate: true },
      }),
    ]);

    const countByUser = new Map<string, number>();
    const bump = (userId: string) =>
      countByUser.set(userId, (countByUser.get(userId) ?? 0) + 1);
    for (const sub of subscriptions) {
      if (occurrencesInRange(sub, tomorrow, dayAfter).length > 0) {
        bump(sub.userId);
      }
    }
    for (const row of owed) {
      // expectedDate of today does not count: neither "tomorrow" nor "overdue".
      if (row.expectedDate && !this.isToday(row.expectedDate, today)) {
        bump(row.userId);
      }
    }

    let sent = 0;
    for (const user of pending) {
      const count = countByUser.get(user.id);
      if (!count) continue;
      // Marked BEFORE sending: an overlapping run already skips it.
      if (!(await this.sentNotifications.claim(user.id, KIND, dayKey))) {
        continue;
      }
      let delivered = 0;
      try {
        delivered = await this.pushService.notifyUser(
          user.id,
          'moneyReminder',
          { count, url: FINANCE_PATH },
        );
      } finally {
        // No device received it: unmark, try in the next one.
        if (delivered === 0) {
          await this.sentNotifications.release(user.id, KIND, dayKey);
        }
      }
      if (delivered > 0) sent += 1;
    }
    return sent;
  }

  private isToday(date: Date, today: Date): boolean {
    return date.getTime() === today.getTime();
  }

  private isQuietHour(user: CandidateUser, nowMinutes: number): boolean {
    const { quietHoursStart: start, quietHoursEnd: end } = user;
    if (start === null || end === null || start === end) return false;
    return start < end
      ? nowMinutes >= start && nowMinutes < end
      : nowMinutes >= start || nowMinutes < end;
  }
}
