import { Injectable, Logger } from '@nestjs/common';
import { ProgressStatus, UserStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { resolveMailLanguage } from '../mail/mail-messages';
import { getFrontendUrl } from '../config/app.config';
import { ACTIONABLE_DEADLINE_WHERE } from '../common/task-readiness.util';
import { roundTo } from '../common/round.util';
import { MS_PER_MINUTE } from '../common/time.constants';
import { getLisbonNow, toDateKey } from '../common/date-key.util';
import { lisbonWallClockToUtc } from '../calendar/feed/ics-feed.builder';
import {
  MONTH_KEY_LENGTH,
  MONTHLY_DIGEST_END_MINUTES,
  MONTHLY_DIGEST_MAX_SESSION_MINUTES,
  MONTHLY_DIGEST_PATH,
  MONTHLY_DIGEST_SEND_DAY_OF_MONTH,
  MONTHLY_DIGEST_START_MINUTES,
  MONTHLY_DIGEST_USER_BATCH_SIZE,
} from './monthly-digest.constants';
import { SentNotificationService } from './sent-notification.service';
import { SENT_NOTIFICATION_KIND } from './sent-notification.constants';

const MONTH_FIRST_DAY = '-01';
const KIND = SENT_NOTIFICATION_KIND.MONTHLY_DIGEST;

/** Day 1 of the month, between the start and end hours (Lisbon). */
export function isInMonthlyDigestWindow(
  today: Date,
  nowMinutes: number,
): boolean {
  return (
    today.getUTCDate() === MONTHLY_DIGEST_SEND_DAY_OF_MONTH &&
    nowMinutes >= MONTHLY_DIGEST_START_MINUTES &&
    nowMinutes < MONTHLY_DIGEST_END_MINUTES
  );
}

/** "YYYY-MM" key of the month before that of the given day (UTC midnight). */
export function previousMonthKey(today: Date): string {
  const first = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1),
  );
  return toDateKey(first).slice(0, MONTH_KEY_LENGTH);
}

interface CandidateUser {
  id: string;
  email: string;
  quietHoursStart: number | null;
  quietHoursEnd: number | null;
  pushSubscriptions: { lang: string | null }[];
}

interface UserDigest {
  completedCount: number;
  averageGrade: number | null;
  studyMinutes: number;
  overdueCount: number;
  topAreaName: string | null;
}

/**
 * Monthly email digest: one email per user and per month, on day 1 (Lisbon) from
 * MONTHLY_DIGEST_START_HOUR, with the previous calendar month
 * (completed tasks, study minutes, average grade of completed tasks with
 * a grade, overdue tasks at the end of the month and the most studied area).
 *
 * - Preference: there is no "digest"/"weekly review" column (the weekly
 *   review is only an endpoint, no email), so it reuses the only email
 *   opt-in that exists, deadlineEmailReminders. No new column.
 * - Only includes users with a verified email (emailVerifiedAt) who are not banned;
 *   quiet hours are respected (tries in the following run).
 * - A month without activity (0 completed and 0 study minutes) generates no email.
 * - Batched queries per page of users, always filtered by userId.
 * - Durable dedupe in SentNotification (period = summarized month), survives
 *   restarts. The user is marked BEFORE sending (overlapping runs never
 *   send twice) and unmarked if SMTP fails. An empty month is also
 *   marked (the past month no longer changes).
 */
@Injectable()
export class MonthlyDigestService {
  private readonly logger = new Logger(MonthlyDigestService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailService: MailService,
    private readonly sentNotifications: SentNotificationService,
  ) {}

  /** Users to whom the digest was sent in this run. */
  async sendDigests(): Promise<number> {
    const { today, nowMinutes } = getLisbonNow();
    if (!isInMonthlyDigestWindow(today, nowMinutes)) return 0;
    const month = previousMonthKey(today);

    let sent = 0;
    let cursor: string | undefined;
    for (;;) {
      // Pages by `id > last id` (see DueTodayRemindersService).
      const users = await this.prisma.user.findMany({
        where: {
          status: { not: UserStatus.BANNED },
          deadlineEmailReminders: true,
          emailVerifiedAt: { not: null },
          ...(cursor ? { id: { gt: cursor } } : {}),
        },
        select: {
          id: true,
          email: true,
          quietHoursStart: true,
          quietHoursEnd: true,
          // App language (that of the push subscriptions), for the email.
          pushSubscriptions: {
            select: { lang: true },
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
        },
        orderBy: { id: 'asc' },
        take: MONTHLY_DIGEST_USER_BATCH_SIZE,
      });
      try {
        sent += await this.processPage(users, month, nowMinutes);
      } catch (err) {
        // A failing page must not abort the following ones. Log only the name.
        this.logger.error(
          `Monthly digest: a page failed (${
            err instanceof Error ? err.name : 'erro'
          })`,
        );
      }
      if (users.length < MONTHLY_DIGEST_USER_BATCH_SIZE) break;
      cursor = users[users.length - 1].id;
    }
    if (sent > 0) {
      this.logger.log(`Monthly digest: ${sent} users`);
    }
    return sent;
  }

  private async processPage(
    users: CandidateUser[],
    month: string,
    nowMinutes: number,
  ): Promise<number> {
    const awake = users.filter((u) => !this.isQuietHour(u, nowMinutes));
    if (awake.length === 0) return 0;
    // 1 query: who was already handled this month (durable marker).
    const handled = await this.sentNotifications.claimedUserIds(
      awake.map((u) => u.id),
      KIND,
      month,
    );
    const pending = awake.filter((u) => !handled.has(u.id));
    if (pending.length === 0) return 0;

    const digests = await this.buildDigests(
      pending.map((u) => u.id),
      month,
    );
    const reviewLink = `${getFrontendUrl()}${MONTHLY_DIGEST_PATH}`;

    // Empty month: nothing to report, stays handled (the past month no longer changes).
    // 1 query for all the empty ones of the page.
    const isEmpty = (digest: UserDigest | undefined) =>
      !digest || (digest.completedCount === 0 && digest.studyMinutes === 0);
    await this.sentNotifications.markMany(
      pending.filter((u) => isEmpty(digests.get(u.id))).map((u) => u.id),
      KIND,
      month,
    );

    let sent = 0;
    for (const user of pending) {
      const digest = digests.get(user.id);
      if (!digest || isEmpty(digest)) continue;
      // Marked BEFORE sending: an overlapping run already skips it.
      if (!(await this.sentNotifications.claim(user.id, KIND, month))) {
        continue;
      }
      let delivered = false;
      try {
        delivered = await this.mailService.sendMonthlyDigestEmail(
          user.email,
          { month, ...digest },
          reviewLink,
          resolveMailLanguage(user.pushSubscriptions[0]?.lang),
        );
      } finally {
        // SMTP failed: unmark, retry on the next run.
        if (!delivered) {
          await this.sentNotifications.release(user.id, KIND, month);
        }
      }
      if (delivered) sent += 1;
    }
    return sent;
  }

  /** Monthly numbers for the given users (userId always goes in the filter). */
  private async buildDigests(
    userIds: string[],
    month: string,
  ): Promise<Map<string, UserDigest>> {
    const start = lisbonWallClockToUtc(`${month}${MONTH_FIRST_DAY}`, 0);
    const nextMonthFirst = new Date(`${month}${MONTH_FIRST_DAY}T00:00:00.000Z`);
    nextMonthFirst.setUTCMonth(nextMonthFirst.getUTCMonth() + 1);
    const end = lisbonWallClockToUtc(toDateKey(nextMonthFirst), 0);
    const inMonth = { gte: start, lt: end };
    const userFilter = { in: userIds };

    const [completed, overdue, sessions] = await Promise.all([
      this.prisma.task.groupBy({
        by: ['userId'],
        where: { userId: userFilter, completedAt: inMonth },
        _count: { _all: true },
        _avg: { realGrade: true },
      }),
      // Overdue at the end of the month: real deadline before the end and still not
      // completed at that instant (completed afterwards also counts).
      this.prisma.task.groupBy({
        by: ['userId'],
        where: {
          userId: userFilter,
          date: { lt: end },
          ...ACTIONABLE_DEADLINE_WHERE,
          OR: [
            {
              completedAt: null,
              progressStatus: { not: ProgressStatus.COMPLETED },
            },
            { completedAt: { gte: end } },
          ],
        },
        _count: { _all: true },
      }),
      this.prisma.studySession.findMany({
        where: {
          userId: userFilter,
          startedAt: inMonth,
          endedAt: { not: null },
        },
        select: {
          userId: true,
          startedAt: true,
          endedAt: true,
          area: { select: { name: true } },
        },
      }),
    ]);

    const digests = new Map<string, UserDigest>();
    const digestOf = (userId: string): UserDigest => {
      let digest = digests.get(userId);
      if (!digest) {
        digest = {
          completedCount: 0,
          averageGrade: null,
          studyMinutes: 0,
          overdueCount: 0,
          topAreaName: null,
        };
        digests.set(userId, digest);
      }
      return digest;
    };

    for (const row of completed) {
      const digest = digestOf(row.userId);
      digest.completedCount = row._count._all;
      const avg = row._avg.realGrade;
      digest.averageGrade = avg === null ? null : roundTo(avg);
    }
    for (const row of overdue) {
      digestOf(row.userId).overdueCount = row._count._all;
    }

    const minutesByUser = new Map<string, number>();
    const areaMinutes = new Map<string, Map<string, number>>();
    for (const session of sessions) {
      const minutes = Math.min(
        MONTHLY_DIGEST_MAX_SESSION_MINUTES,
        Math.max(
          0,
          ((session.endedAt as Date).getTime() - session.startedAt.getTime()) /
            MS_PER_MINUTE,
        ),
      );
      minutesByUser.set(
        session.userId,
        (minutesByUser.get(session.userId) ?? 0) + minutes,
      );
      const areaName = session.area?.name;
      if (!areaName) continue;
      const byArea =
        areaMinutes.get(session.userId) ?? new Map<string, number>();
      byArea.set(areaName, (byArea.get(areaName) ?? 0) + minutes);
      areaMinutes.set(session.userId, byArea);
    }
    for (const [userId, minutes] of minutesByUser) {
      const digest = digestOf(userId);
      digest.studyMinutes = Math.round(minutes);
      let top: [string, number] | null = null;
      for (const entry of areaMinutes.get(userId) ?? []) {
        if (!top || entry[1] > top[1]) top = entry;
      }
      digest.topAreaName = top ? top[0] : null;
    }
    return digests;
  }

  private isQuietHour(user: CandidateUser, nowMinutes: number): boolean {
    const { quietHoursStart: start, quietHoursEnd: end } = user;
    if (start === null || end === null || start === end) return false;
    return start < end
      ? nowMinutes >= start && nowMinutes < end
      : nowMinutes >= start || nowMinutes < end;
  }
}
