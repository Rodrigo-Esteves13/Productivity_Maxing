import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  addUtcDays,
  diffUtcDays,
  getLisbonNow,
  lisbonDayBounds,
  parseDateKey,
  toDateKey,
} from '../common/date-key.util';
import {
  DAYS_PER_WEEK,
  FREEZE_LIST_WINDOW_DAYS,
  FREEZE_MAX_DAYS_BACK,
  FREEZE_MAX_PER_WEEK,
  ISO_WEEK_MONDAY_SHIFT,
} from './streak-freeze.constants';
import { isUniqueViolation } from '../common/prisma-errors';

const FREEZE_SELECT = { id: true, dateKey: true, createdAt: true } as const;

export interface StreakFreezeRow {
  id: string;
  dateKey: string;
  createdAt: Date;
}

export interface StreakFreezeStatus {
  todayKey: string;
  freezes: StreakFreezeRow[];
  // Id of today's rest (only that one can be undone), or null.
  todayFreezeId: string | null;
  usedThisWeek: number;
  maxPerWeek: number;
  // Today: no rest yet, week with a free slot and no study session today.
  canFreezeToday: boolean;
}

/** Monday and Sunday (YYYY-MM-DD keys) of the ISO week of `dateKey`. */
export function isoWeekRange(dateKey: string): { from: string; to: string } {
  const day = parseDateKey(dateKey);
  const sinceMonday = (day.getUTCDay() + ISO_WEEK_MONDAY_SHIFT) % DAYS_PER_WEEK;
  const monday = addUtcDays(day, -sinceMonday);
  return {
    from: toDateKey(monday),
    to: toDateKey(addUtcDays(monday, DAYS_PER_WEEK - 1)),
  };
}

/**
 * Study streak rest days: the user says "today (or yesterday) I do not
 * study", and that day bridges the streak (neither extends nor breaks it, see
 * walkStreak). At most FREEZE_MAX_PER_WEEK per ISO week and never on a day
 * that already has a study session. All queries filter by userId.
 */
@Injectable()
export class StreakFreezesService {
  constructor(private readonly prisma: PrismaService) {}

  async status(userId: string): Promise<StreakFreezeStatus> {
    const todayKey = toDateKey(getLisbonNow().today);
    const sinceKey = toDateKey(
      addUtcDays(parseDateKey(todayKey), -FREEZE_LIST_WINDOW_DAYS),
    );
    const week = isoWeekRange(todayKey);
    const fromKey = week.from < sinceKey ? week.from : sinceKey;
    const [rows, activeToday] = await Promise.all([
      this.prisma.streakFreeze.findMany({
        where: { userId, dateKey: { gte: fromKey, lte: todayKey } },
        select: FREEZE_SELECT,
        orderBy: { dateKey: 'desc' },
      }),
      this.hasActivity(userId, todayKey),
    ]);
    const todayFreeze = rows.find((r) => r.dateKey === todayKey) ?? null;
    const usedThisWeek = rows.filter(
      (r) => r.dateKey >= week.from && r.dateKey <= week.to,
    ).length;
    return {
      todayKey,
      freezes: rows.filter((r) => r.dateKey >= sinceKey),
      todayFreezeId: todayFreeze?.id ?? null,
      usedThisWeek,
      maxPerWeek: FREEZE_MAX_PER_WEEK,
      canFreezeToday:
        todayFreeze === null &&
        usedThisWeek < FREEZE_MAX_PER_WEEK &&
        !activeToday,
    };
  }

  /** Idempotent: requesting the same day again returns the existing rest. */
  async create(userId: string, dateKey?: string): Promise<StreakFreezeRow> {
    const todayKey = toDateKey(getLisbonNow().today);
    const key = dateKey ?? todayKey;
    this.assertAllowedDay(key, todayKey);

    const existing = await this.prisma.streakFreeze.findUnique({
      where: { userId_dateKey: { userId, dateKey: key } },
      select: FREEZE_SELECT,
    });
    if (existing) return existing;

    if (await this.hasActivity(userId, key)) {
      throw new BadRequestException(
        'That day already has a study session, so it cannot be a rest day.',
      );
    }
    const week = isoWeekRange(key);
    const weekWhere = {
      userId,
      dateKey: { gte: week.from, lte: week.to },
    };
    if (
      (await this.prisma.streakFreeze.count({ where: weekWhere })) >=
      FREEZE_MAX_PER_WEEK
    ) {
      throw new ConflictException('No rest days left this week.');
    }

    let created: StreakFreezeRow;
    try {
      created = await this.prisma.streakFreeze.create({
        data: { userId, dateKey: key },
        select: FREEZE_SELECT,
      });
    } catch (err) {
      // Parallel duplicate request for the same day: returns the one that won.
      if (isUniqueViolation(err)) {
        const winner = await this.prisma.streakFreeze.findUnique({
          where: { userId_dateKey: { userId, dateKey: key } },
          select: FREEZE_SELECT,
        });
        if (winner) return winner;
      }
      throw err;
    }
    // Two parallel requests for different days of the same week can
    // both pass the count: whatever is above the limit is undone.
    if (
      (await this.prisma.streakFreeze.count({ where: weekWhere })) >
      FREEZE_MAX_PER_WEEK
    ) {
      await this.prisma.streakFreeze.deleteMany({
        where: { id: created.id, userId },
      });
      throw new ConflictException('No rest days left this week.');
    }
    return created;
  }

  /** Only today's rest can be undone (the past stays as is). */
  async remove(userId: string, id: string): Promise<void> {
    const row = await this.prisma.streakFreeze.findFirst({
      where: { id, userId },
      select: { id: true, dateKey: true },
    });
    if (!row) throw new NotFoundException('Rest day not found.');
    const todayKey = toDateKey(getLisbonNow().today);
    if (row.dateKey !== todayKey) {
      throw new BadRequestException("Only today's rest day can be undone.");
    }
    await this.prisma.streakFreeze.deleteMany({ where: { id, userId } });
  }

  private assertAllowedDay(key: string, todayKey: string): void {
    // The DTO regex accepts 2026-02-31: it only counts if the date really exists.
    const parsed = parseDateKey(key);
    if (Number.isNaN(parsed.getTime()) || toDateKey(parsed) !== key) {
      throw new BadRequestException('Invalid date.');
    }
    const daysBack = diffUtcDays(parsed, parseDateKey(todayKey));
    if (daysBack < 0 || daysBack > FREEZE_MAX_DAYS_BACK) {
      throw new BadRequestException(
        'A rest day can only be today or yesterday.',
      );
    }
  }

  // Any session started on that Lisbon day (finished or in progress).
  private async hasActivity(userId: string, dateKey: string): Promise<boolean> {
    const { start, end } = lisbonDayBounds(dateKey);
    const session = await this.prisma.studySession.findFirst({
      where: { userId, startedAt: { gte: start, lt: end } },
      select: { id: true },
    });
    return session !== null;
  }
}
