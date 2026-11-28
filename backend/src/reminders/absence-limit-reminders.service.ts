import { Injectable, Logger } from '@nestjs/common';
import { UserStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from '../push/push.service';
import {
  addUtcDays,
  diffUtcDays,
  getLisbonNow,
  toDateKey,
} from '../common/date-key.util';
import { MINUTES_PER_HOUR } from '../common/time.constants';
import { summarizeAttendance } from '../schedule/attendance-summary.util';
import {
  absenceRisk,
  DEFAULT_ABSENCE_LIMIT_PCT,
} from '../schedule/absence-limit.util';
import { SentNotificationService } from './sent-notification.service';
import { SENT_NOTIFICATION_KIND } from './sent-notification.constants';

const KIND = SENT_NOTIFICATION_KIND.ABSENCE_LIMIT;

interface PageUser {
  id: string;
  quietHoursStart: number | null;
  quietHoursEnd: number | null;
  activePeriod: { startDate: Date; endDate: Date | null } | null;
}

interface AttendanceRow {
  subject: string;
  attended: boolean | null;
  _count: { _all: number };
}

const SCHEDULE_PATH = '/schedule';
// Wakes nobody up in the small hours, even without quiet hours configured.
const EARLIEST_SEND_MINUTES = 9 * MINUTES_PER_HOUR;
// Deterministic send window (Lisbon time): Mondays only, from 09:00
// to 21:00. The weekly dedupe is the durable marker in SentNotification; the
// window still guarantees that nothing is ever sent outside it. The external cron
// may run 4-6h apart (docs/adr/0006-external-cron-for-reminders.md),
// so 12h guarantees at least one run inside the window, and ending at
// 21:00 avoids night pushes (a window until Tuesday 09:00 would be useless at
// night because of EARLIEST_SEND_MINUTES).
const SEND_WEEKDAY_UTC_INDEX = 1; // Monday (today is UTC midnight of the Lisbon day)
const SEND_WINDOW_END_MINUTES = 21 * MINUTES_PER_HOUR;
// Users processed per page (cursor by id, stable order).
export const USER_BATCH_SIZE = 500;
// No active period: looks at the classes of the last 6 months.
const FALLBACK_WINDOW_DAYS = 180;
// The push text lists at most this many subjects, the rest becomes "+N".
const MAX_SUBJECTS_IN_PUSH = 3;
const SUBJECT_SEPARATOR = ', ';
const THURSDAY_INDEX = 4;
const DAYS_PER_WEEK = 7;

/** ISO week key ("2026-W44") of a UTC-midnight day. */
export function isoWeekKey(day: Date): string {
  const d = new Date(day);
  const weekday = d.getUTCDay() || DAYS_PER_WEEK;
  // The ISO week belongs to the year of its Thursday.
  d.setUTCDate(d.getUTCDate() + THURSDAY_INDEX - weekday);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const dayOfYear = diffUtcDays(yearStart, d) + 1;
  const week = Math.ceil(dayOfYear / DAYS_PER_WEEK);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/** Monday, 09:00-21:00 in Lisbon (`today` = UTC midnight of the day). */
export function isInSendWindow(today: Date, nowMinutes: number): boolean {
  return (
    today.getUTCDay() === SEND_WEEKDAY_UTC_INDEX &&
    nowMinutes >= EARLIEST_SEND_MINUTES &&
    nowMinutes < SEND_WINDOW_END_MINUTES
  );
}

/**
 * Weekly "you are close to the absence limit" notification. A single push per user and
 * per ISO week, with all subjects close to/above the limit.
 *
 * Known limitations:
 * - The absence limit is a client only preference (localStorage), so
 *   here the default value (25%) always applies.
 * - Durable weekly dedupe in SentNotification (period = ISO week),
 *   survives restarts/redeploys within the window. Only marked when
 *   some device received it.
 * - Users with no risk today are memoized per day (in-memory memo, only
 *   an optimization) and skipped until the next day, to avoid redoing the query
 *   every 15 min.
 */
@Injectable()
export class AbsenceLimitRemindersService {
  private readonly logger = new Logger(AbsenceLimitRemindersService.name);
  // userId -> day (YYYY-MM-DD, Lisbon) on which they were evaluated with no risk.
  private readonly evaluatedNoRisk = new Map<string, string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly pushService: PushService,
    private readonly sentNotifications: SentNotificationService,
  ) {}

  // The clock comes from getLisbonNow() (Lisbon time).
  async sendWeeklyReminders(): Promise<number> {
    const { today, nowMinutes } = getLisbonNow();
    if (!isInSendWindow(today, nowMinutes)) return 0;
    const week = isoWeekKey(today);
    const dayKey = toDateKey(today);
    // New day: forgets the previous ones (the map does not grow forever).
    for (const [userId, day] of this.evaluatedNoRisk) {
      if (day !== dayKey) this.evaluatedNoRisk.delete(userId);
    }

    let sent = 0;
    let cursor: string | undefined;
    for (;;) {
      // Pages by `id > last id` and not by Prisma cursor+skip: that one
      // always skips 1 row from the cursor, and if the last user of the page
      // stopped matching the filter meanwhile (e.g. notifyUser just
      // deleted their dead subscription, 404/410) the skip would eat the next user;
      // if the user was deleted, the cursor did not exist and the rest went unseen.
      const users = await this.prisma.user.findMany({
        where: {
          status: { not: UserStatus.BANNED },
          pushSubscriptions: { some: {} },
          ...(cursor ? { id: { gt: cursor } } : {}),
        },
        select: {
          id: true,
          quietHoursStart: true,
          quietHoursEnd: true,
          activePeriod: { select: { startDate: true, endDate: true } },
        },
        orderBy: { id: 'asc' },
        take: USER_BATCH_SIZE,
      });
      // 1 query per page: who was already notified this week.
      const notified = await this.sentNotifications.claimedUserIds(
        users.map((u) => u.id),
        KIND,
        week,
      );
      const candidates = users.filter(
        (user) =>
          !notified.has(user.id) &&
          this.evaluatedNoRisk.get(user.id) !== dayKey &&
          !this.isQuietHour(user, nowMinutes),
      );
      // Page query failure: log only the error name and move on to the
      // next page (does not abort the run).
      let attendance: Map<string, AttendanceRow[]>;
      try {
        attendance = await this.loadAttendance(candidates, today);
      } catch (err) {
        this.logger.error(
          `Absence limit: failed to read a page (${
            err instanceof Error ? err.name : 'error'
          })`,
        );
        attendance = new Map();
      }
      for (const user of candidates) {
        const userRows = attendance.get(user.id);
        if (!userRows) continue;
        // A failing user must not abort the run for the following ones (the order
        // is deterministic, the same ones would always go without notification). Log only the id.
        try {
          if (await this.processUser(user.id, userRows, { week, dayKey })) {
            sent += 1;
          }
        } catch (err) {
          this.logger.error(
            `Absence limit: failed for user ${user.id} (${
              err instanceof Error ? err.name : 'error'
            })`,
          );
        }
      }
      if (users.length < USER_BATCH_SIZE) break;
      cursor = users[users.length - 1].id;
    }
    if (sent > 0) {
      this.logger.log(`Absence limit: ${sent} users notified`);
    }
    return sent;
  }

  /**
   * Absences of the users of the page. Each user has their own window (period start
   * to today or to the period end): users with the same window share a
   * single groupBy (userId in [...]), so the cost is one query per distinct
   * window and not one per user. Users without classes get an empty list.
   */
  private async loadAttendance(
    users: PageUser[],
    today: Date,
  ): Promise<Map<string, AttendanceRow[]>> {
    const byWindow = new Map<
      string,
      { from: Date; endOfTo: Date; ids: string[] }
    >();
    for (const user of users) {
      const from =
        user.activePeriod?.startDate ??
        addUtcDays(today, -FALLBACK_WINDOW_DAYS);
      const periodEnd = user.activePeriod?.endDate;
      const to = periodEnd && periodEnd < today ? periodEnd : today;
      // The period end includes the whole day (same rule as /attendance).
      const endOfTo = new Date(to);
      endOfTo.setUTCHours(23, 59, 59, 999);
      const key = `${from.getTime()}|${endOfTo.getTime()}`;
      const bucket = byWindow.get(key) ?? { from, endOfTo, ids: [] };
      bucket.ids.push(user.id);
      byWindow.set(key, bucket);
    }

    const result = new Map<string, AttendanceRow[]>();
    for (const { from, endOfTo, ids } of byWindow.values()) {
      for (const id of ids) result.set(id, []);
      const grouped = await this.prisma.classOccurrence.groupBy({
        by: ['userId', 'subject', 'attended'],
        where: {
          userId: { in: ids },
          date: { gte: from, lte: endOfTo },
          cancelled: false,
        },
        _count: { _all: true },
      });
      for (const { userId, ...row } of grouped) {
        result.get(userId)?.push(row);
      }
    }
    return result;
  }

  private async processUser(
    userId: string,
    rows: AttendanceRow[],
    ctx: { week: string; dayKey: string },
  ): Promise<boolean> {
    const { week, dayKey } = ctx;
    const risky = summarizeAttendance(rows).filter(
      (row) => absenceRisk(row, DEFAULT_ABSENCE_LIMIT_PCT) !== 'none',
    );
    if (risky.length === 0) {
      this.evaluatedNoRisk.set(userId, dayKey);
      return false;
    }

    const shown = risky
      .slice(0, MAX_SUBJECTS_IN_PUSH)
      .map((row) => row.subject)
      .join(SUBJECT_SEPARATOR);
    const extra = risky.length - MAX_SUBJECTS_IN_PUSH;
    // Marked BEFORE sending: an overlapping run already skips it.
    if (!(await this.sentNotifications.claim(userId, KIND, week))) {
      return false;
    }
    let delivered = 0;
    try {
      delivered = await this.pushService.notifyUser(
        userId,
        'absenceLimitNear',
        {
          title: extra > 0 ? `${shown} +${extra}` : shown,
          url: SCHEDULE_PATH,
        },
      );
    } finally {
      // No device received it: unmark, try in the next one.
      if (delivered === 0) {
        await this.sentNotifications.release(userId, KIND, week);
      }
    }
    return delivered > 0;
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
