import { Injectable, Logger } from '@nestjs/common';
import { ProgressStatus, UserStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from '../push/push.service';
import { ACTIONABLE_DEADLINE_WHERE } from '../common/task-readiness.util';
import {
  getLisbonNow,
  lisbonDayBounds,
  toDateKey,
} from '../common/date-key.util';
import {
  DUE_TODAY_DIGEST_END_MINUTES,
  DUE_TODAY_DIGEST_PATH,
  DUE_TODAY_DIGEST_START_MINUTES,
  DUE_TODAY_DIGEST_USER_BATCH_SIZE,
} from './due-today-reminders.constants';
import { SentNotificationService } from './sent-notification.service';
import { SENT_NOTIFICATION_KIND } from './sent-notification.constants';

const KIND = SENT_NOTIFICATION_KIND.DUE_TODAY_DIGEST;

/** 08:00-12:00 in Lisbon (`nowMinutes` = minutes since midnight). */
export function isInDueTodayDigestWindow(nowMinutes: number): boolean {
  return (
    nowMinutes >= DUE_TODAY_DIGEST_START_MINUTES &&
    nowMinutes < DUE_TODAY_DIGEST_END_MINUTES
  );
}

interface CandidateUser {
  id: string;
  quietHoursStart: number | null;
  quietHoursEnd: number | null;
}

/**
 * Morning summary: a single push per user and per Lisbon day, "N tasks for
 * today", without titles or course names (the lock screen is public).
 * Counts pending tasks (not completed) with a firm deadline today, either the date
 * (presentation) or the submission (submissionDate).
 *
 * - Only includes users with push devices who enabled deadline notifications
 *   (deadlinePushReminders, the same switch as the "1 day left" reminder);
 *   user quiet hours are respected.
 * - Blocked tasks or ones with a date to be set/surprise do not count (only real
 *   deadlines that can be met, like "Today").
 * - Durable daily dedupe in SentNotification (survives restarts). Only
 *   marked when some device received it.
 * - Users with 0 tasks today are not marked: a task created later, still
 *   within the window, counts in the following run.
 */
@Injectable()
export class DueTodayRemindersService {
  private readonly logger = new Logger(DueTodayRemindersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pushService: PushService,
    private readonly sentNotifications: SentNotificationService,
  ) {}

  // The clock comes from getLisbonNow() (Lisbon time).
  async sendReminders(): Promise<number> {
    const { today, nowMinutes } = getLisbonNow();
    if (!isInDueTodayDigestWindow(nowMinutes)) return 0;
    const dayKey = toDateKey(today);

    let sent = 0;
    let cursor: string | undefined;
    for (;;) {
      // Pages by `id > last id` (see AbsenceLimitRemindersService).
      const users = await this.prisma.user.findMany({
        where: {
          status: { not: UserStatus.BANNED },
          deadlinePushReminders: true,
          pushSubscriptions: { some: {} },
          ...(cursor ? { id: { gt: cursor } } : {}),
        },
        select: { id: true, quietHoursStart: true, quietHoursEnd: true },
        orderBy: { id: 'asc' },
        take: DUE_TODAY_DIGEST_USER_BATCH_SIZE,
      });
      try {
        sent += await this.processPage(users, dayKey, nowMinutes);
      } catch (err) {
        // A failing page must not abort the following ones. Log only the name.
        this.logger.error(
          `Day summary: a page failed (${
            err instanceof Error ? err.name : 'erro'
          })`,
        );
      }
      if (users.length < DUE_TODAY_DIGEST_USER_BATCH_SIZE) break;
      cursor = users[users.length - 1].id;
    }
    if (sent > 0) {
      this.logger.log(`Day summary: ${sent} users notified`);
    }
    return sent;
  }

  private async processPage(
    users: CandidateUser[],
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

    // 1 query for the whole page: how many pending tasks are due today, per
    // user. userId is always in the filter (only tasks of the user).
    const { start, end } = lisbonDayBounds(dayKey);
    const todayWindow = { gte: start, lt: end };
    const rows = await this.prisma.task.groupBy({
      by: ['userId'],
      where: {
        userId: { in: pending.map((u) => u.id) },
        progressStatus: { not: ProgressStatus.COMPLETED },
        completedAt: null,
        ...ACTIONABLE_DEADLINE_WHERE,
        OR: [{ date: todayWindow }, { submissionDate: todayWindow }],
      },
      _count: { _all: true },
    });
    const countByUser = new Map(rows.map((r) => [r.userId, r._count._all]));

    let sent = 0;
    for (const user of pending) {
      const count = countByUser.get(user.id) ?? 0;
      if (count === 0) continue;
      // Marked BEFORE sending: an overlapping run already skips it.
      if (!(await this.sentNotifications.claim(user.id, KIND, dayKey))) {
        continue;
      }
      let delivered = 0;
      try {
        delivered = await this.pushService.notifyUser(
          user.id,
          'dueTodayDigest',
          { count, url: DUE_TODAY_DIGEST_PATH },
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

  private isQuietHour(user: CandidateUser, nowMinutes: number): boolean {
    const { quietHoursStart: start, quietHoursEnd: end } = user;
    if (start === null || end === null || start === end) return false;
    return start < end
      ? nowMinutes >= start && nowMinutes < end
      : nowMinutes >= start || nowMinutes < end;
  }
}
