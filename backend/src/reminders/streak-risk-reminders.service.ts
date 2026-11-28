import { Injectable, Logger } from '@nestjs/common';
import { UserStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from '../push/push.service';
import {
  getLisbonNow,
  lisbonDayBounds,
  toDateKey,
  toLisbonDateKey,
} from '../common/date-key.util';
import { MINUTES_PER_HOUR } from '../common/time.constants';
import { walkStreak } from '../study-sessions/study-streak.util';
import { SentNotificationService } from './sent-notification.service';
import { SENT_NOTIFICATION_KIND } from './sent-notification.constants';

const KIND = SENT_NOTIFICATION_KIND.STREAK_RISK;

// Only notifies those who already have a streak worth saving.
export const STREAK_RISK_MIN_DAYS = 3;
// Sending window (Lisbon time): evening, still in time to study before
// midnight. The external cron runs every 15 min
// (docs/adr/0006-external-cron-for-reminders.md), so there are several
// runs within the window and a failed send is retried.
export const STREAK_RISK_WINDOW_START_MINUTES = 20 * MINUTES_PER_HOUR;
export const STREAK_RISK_WINDOW_END_MINUTES = 22 * MINUTES_PER_HOUR;
// Users processed per page (cursor by id, stable order).
export const STREAK_RISK_USER_BATCH_SIZE = 500;
const STUDY_PATH = '/focus';

/** 20:00-22:00 in Lisbon (`nowMinutes` = minutes since midnight). */
export function isInStreakRiskWindow(nowMinutes: number): boolean {
  return (
    nowMinutes >= STREAK_RISK_WINDOW_START_MINUTES &&
    nowMinutes < STREAK_RISK_WINDOW_END_MINUTES
  );
}

interface CandidateUser {
  id: string;
  quietHoursStart: number | null;
  quietHoursEnd: number | null;
}

/**
 * "Your streak is at risk" notification: a single push per user per Lisbon
 * day, in the late afternoon/evening, to those with a study streak >= minimum who
 * have not studied today yet (no finished session and no session in progress).
 * Completed tasks do not count: the streak is only about study sessions.
 *
 * - The streak comes from walkStreak (same as GET /study-sessions/streak). Today
 *   is never a "miss"; if there is a stored freeze, missing today spends the freeze
 *   and the streak survives, so it is NOT a risk and no notification is sent.
 * - Whoever requested a rest day for today (StreakFreeze) is not notified; past
 *   rest days bridge the streak.
 * - Whoever turned off notifications (no push devices) is not even in the query;
 *   the user quiet hours are respected.
 * - Durable daily dedupe in SentNotification (survives restarts). It is only
 *   marked when some device received it.
 * - Whoever needs no notification today (already studied, or short streak) is
 *   remembered per day (in memory only: it is an optimization, not the dedupe) and
 *   skipped in later runs, without redoing the queries.
 */
@Injectable()
export class StreakRiskRemindersService {
  private readonly logger = new Logger(StreakRiskRemindersService.name);
  // userId -> day on which it was proven that there is nothing to notify.
  private readonly settledDay = new Map<string, string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly pushService: PushService,
    private readonly sentNotifications: SentNotificationService,
  ) {}

  // The clock comes from getLisbonNow() (Lisbon time).
  async sendReminders(): Promise<number> {
    const { today, nowMinutes } = getLisbonNow();
    if (!isInStreakRiskWindow(nowMinutes)) return 0;
    const dayKey = toDateKey(today);
    // New day: forgets the previous ones (the map does not grow endlessly).
    for (const [userId, day] of this.settledDay) {
      if (day !== dayKey) this.settledDay.delete(userId);
    }

    let sent = 0;
    let cursor: string | undefined;
    for (;;) {
      // Paginates by `id > last id` (see AbsenceLimitRemindersService).
      const users = await this.prisma.user.findMany({
        where: {
          status: { not: UserStatus.BANNED },
          pushSubscriptions: { some: {} },
          ...(cursor ? { id: { gt: cursor } } : {}),
        },
        select: { id: true, quietHoursStart: true, quietHoursEnd: true },
        orderBy: { id: 'asc' },
        take: STREAK_RISK_USER_BATCH_SIZE,
      });
      try {
        sent += await this.processPage(users, dayKey, nowMinutes);
      } catch (err) {
        // A failing page must not abort the following ones. Log only the name.
        this.logger.error(
          `Streak at risk: a page failed (${
            err instanceof Error ? err.name : 'error'
          })`,
        );
      }
      if (users.length < STREAK_RISK_USER_BATCH_SIZE) break;
      cursor = users[users.length - 1].id;
    }
    if (sent > 0) {
      this.logger.log(`Streak at risk: ${sent} users notified`);
    }
    return sent;
  }

  private async processPage(
    users: CandidateUser[],
    dayKey: string,
    nowMinutes: number,
  ): Promise<number> {
    const unsettled = users.filter(
      (u) =>
        this.settledDay.get(u.id) !== dayKey &&
        !this.isQuietHour(u, nowMinutes),
    );
    if (unsettled.length === 0) return 0;
    // 1 query: who has already been notified today (durable marker).
    const notified = await this.sentNotifications.claimedUserIds(
      unsettled.map((u) => u.id),
      KIND,
      dayKey,
    );
    const pending = unsettled.filter((u) => !notified.has(u.id));
    if (pending.length === 0) return 0;

    // Step 1 (1 query for the whole page): who has already studied today. Only a
    // study session counts, as in the streak (getStreak/walkStreak): a completed
    // task does not save the streak, so it does not cancel the notification.
    // - session finished today: the streak is saved, resolved for the day;
    // - session in progress (endedAt null, started today): studying right now,
    //   not notified in this run, but not resolved either (the session may be
    //   discarded and the streak becomes at risk again).
    const { start, end } = lisbonDayBounds(dayKey);
    const ids = pending.map((u) => u.id);
    const sessionsToday = await this.prisma.studySession.findMany({
      where: {
        userId: { in: ids },
        startedAt: { gte: start, lt: end },
      },
      select: { userId: true, endedAt: true },
    });
    const studyingToday = new Set<string>();
    for (const row of sessionsToday) {
      studyingToday.add(row.userId);
      if (row.endedAt !== null) this.settledDay.set(row.userId, dayKey);
    }
    const idle = pending.filter((u) => !studyingToday.has(u.id));
    if (idle.length === 0) return 0;

    // Step 2 (1 query): requested rest days (StreakFreeze). Whoever rests
    // today is not at risk: resolved for the day. The other rest days
    // enter the streak calculation (they bridge it).
    const freezes = await this.prisma.streakFreeze.findMany({
      where: { userId: { in: idle.map((u) => u.id) } },
      select: { userId: true, dateKey: true },
    });
    const frozenByUser = new Map<string, Set<string>>();
    for (const row of freezes) {
      let days = frozenByUser.get(row.userId);
      if (!days) {
        days = new Set();
        frozenByUser.set(row.userId, days);
      }
      days.add(row.dateKey);
    }
    const restless = idle.filter((u) => {
      if (!frozenByUser.get(u.id)?.has(dayKey)) return true;
      this.settledDay.set(u.id, dayKey);
      return false;
    });
    if (restless.length === 0) return 0;

    // Step 3 (1 query): history of the remaining ones, to compute the streak.
    const history = await this.prisma.studySession.findMany({
      where: {
        userId: { in: restless.map((u) => u.id) },
        endedAt: { not: null },
      },
      select: { userId: true, startedAt: true },
    });
    const daysByUser = new Map<string, Set<string>>();
    const firstDayByUser = new Map<string, string>();
    for (const row of history) {
      const key = toLisbonDateKey(row.startedAt);
      let days = daysByUser.get(row.userId);
      if (!days) {
        days = new Set();
        daysByUser.set(row.userId, days);
      }
      days.add(key);
      // ISO keys sort as text: the first day is the smallest.
      const first = firstDayByUser.get(row.userId);
      if (first === undefined || key < first) {
        firstDayByUser.set(row.userId, key);
      }
    }

    let sent = 0;
    for (const user of restless) {
      const days = daysByUser.get(user.id);
      const firstDay = firstDayByUser.get(user.id);
      const streak =
        days && firstDay
          ? walkStreak(days, firstDay, dayKey, frozenByUser.get(user.id))
          : null;
      // With a stored freeze, missing today does not break the streak: not a risk.
      const atRisk =
        streak !== null &&
        streak.currentStreak >= STREAK_RISK_MIN_DAYS &&
        streak.freezesAvailable === 0;
      if (!atRisk) {
        this.settledDay.set(user.id, dayKey);
        continue;
      }
      // Marked BEFORE sending: an overlapping run already skips it.
      if (!(await this.sentNotifications.claim(user.id, KIND, dayKey))) {
        continue;
      }
      let delivered = 0;
      try {
        delivered = await this.pushService.notifyUser(user.id, 'streakRisk', {
          count: streak.currentStreak,
          url: STUDY_PATH,
        });
      } finally {
        // No device received it: unmark, retry on the next one.
        if (delivered === 0) {
          await this.sentNotifications.release(user.id, KIND, dayKey);
        }
      }
      if (delivered > 0) sent += 1;
    }
    return sent;
  }

  private isQuietHour(user: CandidateUser, nowMinutes: number): boolean {
    const { quietHoursStart: start, quietHoursEnd: end } = user;
    if (start === null || end === null || start === end) return false;
    return start < end
      ? nowMinutes >= start && nowMinutes < end
      : nowMinutes >= start || nowMinutes < end;
  }
}
