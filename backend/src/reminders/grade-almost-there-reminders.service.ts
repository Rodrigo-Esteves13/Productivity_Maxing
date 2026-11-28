import { Injectable, Logger } from '@nestjs/common';
import { Prisma, UserStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from '../push/push.service';
import { getLisbonNow, toDateKey } from '../common/date-key.util';
import { MINUTES_PER_HOUR } from '../common/time.constants';
import { CourseRiskService } from '../course-risk/course-risk.service';
import type { CourseRiskOverviewRow } from '../course-risk/course-risk-overview.types';
import { SentNotificationService } from './sent-notification.service';
import { SENT_NOTIFICATION_KIND } from './sent-notification.constants';
import { NOT_DELETED } from '../prisma/soft-delete';

const KIND = SENT_NOTIFICATION_KIND.GRADE_ALMOST_THERE;

const GRADES_PATH = '/course-risk';
// Weight already graded from which the course counts as "almost there"
// (at most 100 - this value % still left to grade).
export const ALMOST_THERE_FROM_PCT = 85;
const FULL_WEIGHT_PCT = 100;
// Daily window (Lisbon time): never wakes anyone up in the small hours.
const SEND_WINDOW_START_MINUTES = 9 * MINUTES_PER_HOUR;
const SEND_WINDOW_END_MINUTES = 21 * MINUTES_PER_HOUR;
// Users processed per page (cursor by id, stable order).
export const USER_BATCH_SIZE = 200;

/**
 * SQL pre-filter before the heavy risk calculation: only users with counting
 * weight in a non archived period (grade component, or task with weight).
 * Without either there is no "almost there" course, so it is not worth
 * calling courseRisk.overview. Same period criterion as the overview.
 */
export const HAS_WEIGHTED_WORK_WHERE: Prisma.UserWhereInput = {
  OR: [
    { gradeComponents: { some: { period: { isArchived: false } } } },
    {
      tasks: {
        some: {
          ...NOT_DELETED,
          weightPercentage: { not: null },
          period: { isArchived: false },
        },
      },
    },
  ],
};

/** Graded courses with 85% to less than 100% of the weight already graded. */
export function almostThereRows(
  rows: readonly CourseRiskOverviewRow[],
): CourseRiskOverviewRow[] {
  return rows.filter(
    (row) =>
      row.status === 'assessed' &&
      row.gradedWeightPct >= ALMOST_THERE_FROM_PCT &&
      row.gradedWeightPct < FULL_WEIGHT_PCT,
  );
}

/**
 * "Almost there" notification: a course already has almost all the weight graded. One push
 * per course (marker period = areaId), with the remaining weight. The durable
 * marker is deleted by the 62 day cleanup; if the course is still almost
 * complete then, the notification may come back once.
 *
 * The risk calculation is heavy, so each user is evaluated at most once
 * per day (in-memory memo, only an optimization).
 */
@Injectable()
export class GradeAlmostThereRemindersService {
  private readonly logger = new Logger(GradeAlmostThereRemindersService.name);
  // userId -> day (YYYY-MM-DD, Lisbon) on which they were evaluated.
  private readonly evaluated = new Map<string, string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly pushService: PushService,
    private readonly courseRisk: CourseRiskService,
    private readonly sentNotifications: SentNotificationService,
  ) {}

  async sendReminders(): Promise<number> {
    const { today, nowMinutes } = getLisbonNow();
    if (
      nowMinutes < SEND_WINDOW_START_MINUTES ||
      nowMinutes >= SEND_WINDOW_END_MINUTES
    ) {
      return 0;
    }
    const dayKey = toDateKey(today);
    for (const [userId, day] of this.evaluated) {
      if (day !== dayKey) this.evaluated.delete(userId);
    }

    let sent = 0;
    let cursor: string | undefined;
    for (;;) {
      const users = await this.prisma.user.findMany({
        where: {
          status: { not: UserStatus.BANNED },
          pushSubscriptions: { some: {} },
          ...HAS_WEIGHTED_WORK_WHERE,
          ...(cursor ? { id: { gt: cursor } } : {}),
        },
        select: { id: true, quietHoursStart: true, quietHoursEnd: true },
        orderBy: { id: 'asc' },
        take: USER_BATCH_SIZE,
      });
      for (const user of users) {
        if (this.evaluated.get(user.id) === dayKey) continue;
        if (this.isQuietHour(user, nowMinutes)) continue;
        // A failing user must not abort the run for the following ones.
        try {
          this.evaluated.set(user.id, dayKey);
          sent += await this.processUser(user.id);
        } catch (err) {
          this.logger.error(
            `Almost there: failed for user ${user.id} (${
              err instanceof Error ? err.name : 'error'
            })`,
          );
        }
      }
      if (users.length < USER_BATCH_SIZE) break;
      cursor = users[users.length - 1].id;
    }
    if (sent > 0) this.logger.log(`Almost there: ${sent} notifications sent`);
    return sent;
  }

  /** Returns 1 if some notification reached the user (one push per new course). */
  private async processUser(userId: string): Promise<number> {
    const overview = await this.courseRisk.overview(userId);
    let delivered = 0;
    for (const row of almostThereRows(overview.courses)) {
      // Marked BEFORE sending: an overlapping run already skips it.
      if (!(await this.sentNotifications.claim(userId, KIND, row.areaId))) {
        continue;
      }
      let reached = 0;
      try {
        reached = await this.pushService.notifyUser(
          userId,
          'gradeAlmostThere',
          {
            title: row.areaName,
            count: Math.round(FULL_WEIGHT_PCT - row.gradedWeightPct),
            url: GRADES_PATH,
          },
        );
      } finally {
        if (reached === 0) {
          await this.sentNotifications.release(userId, KIND, row.areaId);
        }
      }
      delivered += reached > 0 ? 1 : 0;
    }
    return delivered > 0 ? 1 : 0;
  }

  private isQuietHour(
    user: { quietHoursStart: number | null; quietHoursEnd: number | null },
    nowMinutes: number,
  ): boolean {
    const { quietHoursStart: start, quietHoursEnd: end } = user;
    if (start === null || end === null || start === end) return false;
    return start < end
      ? nowMinutes >= start && nowMinutes < end
      : nowMinutes >= start || nowMinutes < end;
  }
}
