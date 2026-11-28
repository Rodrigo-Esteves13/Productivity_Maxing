import { assertAreaAccessible } from '../areas/area-access';
import { assertTaskOwned } from '../tasks/task-access';
import { isUniqueViolation } from '../common/prisma-errors';
import {
  MS_PER_DAY,
  MS_PER_MINUTE,
  MS_PER_SECOND,
} from '../common/time.constants';
import {
  addUtcDays,
  getLisbonNow,
  lisbonDayBounds,
  toDateKey,
  toLisbonDateKey,
} from '../common/date-key.util';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { walkStreak } from './study-streak.util';
import { DAYS_PER_WEEK } from './streak-freeze.constants';
import { StartStudySessionDto } from './dto/start-study-session.dto';
import { StopStudySessionDto } from './dto/stop-study-session.dto';
import { CreateManualSessionDto } from './dto/create-manual-session.dto';
import { UpdateStudySessionDto } from './dto/update-study-session.dto';
import { HeartbeatStudySessionDto } from './dto/heartbeat-study-session.dto';
import {
  aggregateDistractionStats,
  DISTRACTION_STATS_DEFAULT_DAYS,
  type DistractionStats,
} from './distraction-stats.util';
import {
  MAX_SESSION_MINUTES,
  validateSessionWindow,
} from './session-window.util';
import {
  HISTORY_DEFAULT_DAYS,
  HISTORY_MAX_DAYS,
  HISTORY_MAX_ROWS,
} from './study-sessions.constants';
import {
  activeLisbonDaysSql,
  areaTotalsSql,
  weekdayHourTotalsSql,
  type ActiveDayRow,
  type AreaTotalRow,
  type WeekdayHourRow,
} from './study-sessions.sql';

// B-46: the heatmap had a per-user in-memory cache (Map with no
// size limit, one copy per Render instance). Removed: the aggregation
// moved to SQL (GROUP BY in Postgres, at most 7x24 rows returned),
// so there is no longer repeated work worth storing, and there are no
// longer different results between instances or forgotten invalidations.
const ACTIVE_SESSION_MESSAGE =
  'You already have an active study session. Stop it before starting another one.';
const NO_AREA_NAME = 'No area';

// An "active" session without a heartbeat for longer than this is treated
// as forgotten, not as actually running, see autoCloseIfStale()
// further below. Deliberately much larger than the frontend
// HEARTBEAT_INTERVAL_MS (60s, see StudySessionProvider.tsx): a background
// tab can have its heartbeat setInterval throttled by the
// browser, and this has to tolerate losing a few heartbeats in a row without
// closing a session that is genuinely still running.
const STALE_SESSION_THRESHOLD_MS = 10 * 60 * 1000;

// Longest focus block the frontend lets you plan (MAX_FOCUS_MINUTES
// in lib/focusTimer.ts). The block end sent by the heartbeat is never accepted
// beyond startedAt + this: it is the user saying it, but an
// absurd value must not keep a session alive for hours without contact.
const MAX_PLANNED_FOCUS_MS = 240 * MS_PER_MINUTE;
const MAX_SESSION_MS = MAX_SESSION_MINUTES * MS_PER_MINUTE;

// Only used when the automatically closed session had no note
// already written by the user. Never replaces a real note.
const AUTO_CLOSE_NOTE =
  'Auto-stopped: the app lost contact with this session (tab closed or device went to sleep).';

// Cap of the distraction counter of a session (nobody really clicks 500
// times; above this it is a script).
const MAX_DISTRACTIONS_PER_SESSION = 500;

const SESSION_SELECT = {
  id: true,
  startedAt: true,
  endedAt: true,
  note: true,
  focusRating: true,
  isManual: true,
  distractionCount: true,
  taskId: true,
  areaId: true,
  task: { select: { id: true, title: true } },
  area: { select: { id: true, name: true, colorHex: true } },
} satisfies Prisma.StudySessionSelect;

type SessionWithRelations = Prisma.StudySessionGetPayload<{
  select: typeof SESSION_SELECT;
}>;

// One cell of the heatmap grid: weekday (0=Sunday..6=Saturday) x
// 4h block of the day (0=00h-04h, 1=04h-08h, ..., 5=20h-24h). A 7x6 grid
// instead of 7x24: with the data volume of a single user, an exact-hour
// heatmap would be too sparse to be readable;
// 4h blocks already show a useful pattern ("I study better in the afternoon").
// Exported: StudyPlanService needs to map an exact minute of day
// to the same 4h bucket of the heatmap, to prefer free slots in the
// hours where the user historically studies best.
export const HOUR_BUCKET_SIZE = 4;
const HOUR_BUCKET_COUNT = 24 / HOUR_BUCKET_SIZE;

export interface HeatmapCell {
  dayOfWeek: number; // 0-6
  hourBucket: number; // 0-5
  totalMinutes: number;
  sessionCount: number;
}

// Streak freeze rules live in study-streak.util.ts (walkStreak).

export interface StudyStreak {
  currentStreak: number;
  longestStreak: number;
  freezesAvailable: number;
  freezesUsedTotal: number;
  activeToday: boolean;
  // true when the streak exists (>0) but there is no activity today yet. Gives
  // the frontend a signal to show "you can still save today's
  // streak" without the backend deciding HOW to show it.
  atRisk: boolean;
  // Today is a requested rest day (StreakFreeze): the streak is not at risk.
  restDayToday: boolean;
}

export interface TaskPriorityRow {
  id: string;
  title: string;
  date: string;
  difficulty: string;
  weightPercentage: number | null;
  areaName: string;
}

// One row of TimeByAreaCard.tsx on the Dashboard - total study time per
// Area, across all-time finished sessions.
export interface AreaTimeBreakdown {
  areaId: string | null; // null = sessions with no resolvable Area at all
  areaName: string;
  areaColorHex: string | null;
  totalMinutes: number;
  sessionCount: number;
}

@Injectable()
export class StudySessionsService {
  constructor(private readonly prisma: PrismaService) {}

  async start(userId: string, dto: StartStudySessionDto) {
    // Before looking at "do you already have an active session?": if that active
    // session has been idle for more than STALE_SESSION_THRESHOLD_MS without a
    // heartbeat, it is not a running session, it is a forgotten one.
    // It closes itself here, so it does not block Rodrigo from starting a
    // new one just because he forgot to stop yesterday's.
    await this.autoCloseIfStale(userId);

    // Only one active session per user at a time. Avoids overlaps
    // that would corrupt the heatmap and the history (e.g. starting 2 sessions in
    // 2 tabs and stopping only one).
    const active = await this.prisma.studySession.findFirst({
      where: { userId, endedAt: null },
      select: { id: true },
    });
    if (active) {
      throw new ConflictException(ACTIVE_SESSION_MESSAGE);
    }

    const task = dto.taskId
      ? await this.assertTaskOwnership(userId, dto.taskId)
      : null;
    if (dto.areaId) {
      await this.assertAreaExists(userId, dto.areaId);
    }

    let session: Prisma.StudySessionGetPayload<{
      select: typeof SESSION_SELECT;
    }>;
    try {
      session = await this.prisma.studySession.create({
        data: {
          userId,
          taskId: dto.taskId ?? null,
          // With no area chosen, uses the task's (e.g. "Start" on a plan block).
          areaId: dto.areaId ?? task?.areaId ?? null,
          note: dto.note ?? null,
          // Starts already with an "origin" heartbeat. Avoids a session
          // idle in the first seconds (before the first real ping from the
          // frontend) being read as "no heartbeat" by autoCloseIfStale.
          lastHeartbeatAt: new Date(),
        },
        select: SESSION_SELECT,
      });
    } catch (error) {
      // B-23: two parallel starts both pass the findFirst above. With the
      // partial unique index (userId WHERE endedAt IS NULL) the second fails
      // with P2002; returns the same 409 as the normal path. Without the index
      // (before the migration) this branch never runs.
      if (isUniqueViolation(error))
        throw new ConflictException(ACTIVE_SESSION_MESSAGE);
      throw error;
    }

    return this.toResponse(session);
  }

  async stop(userId: string, id: string, dto: StopStudySessionDto) {
    // where: { id, userId }: do not rely only on a prior findFirst() (defence
    // in depth against IDOR, even if unlikely here since
    // ownership is validated first).
    const existing = await this.prisma.studySession.findFirst({
      where: { id, userId },
      select: { id: true, startedAt: true, endedAt: true },
    });
    if (!existing) {
      throw new NotFoundException(
        `Study session not found or you don't have access.`,
      );
    }
    if (existing.endedAt) {
      throw new ConflictException('This session has already been stopped.');
    }

    // Optional endedAt: "I stopped studying at 14:32 and only remembered now".
    // Validated against the real start and never in the future.
    // A session forgotten open for more than MAX_SESSION_MINUTES (heartbeats
    // keeping it alive all night) is closed at the limit instead of returning 400
    // forever: before, it could never be stopped again.
    const now = new Date();
    const endedAt = clampToMaxSession(
      existing.startedAt,
      dto.endedAt ? new Date(dto.endedAt) : now,
    );
    const problem = validateSessionWindow(existing.startedAt, endedAt, now);
    if (problem) throw new BadRequestException(problem);

    const session = await this.prisma.studySession.update({
      where: { id, userId },
      data: {
        endedAt,
        ...(dto.note !== undefined ? { note: dto.note } : {}),
        ...(dto.focusRating !== undefined
          ? { focusRating: dto.focusRating }
          : {}),
      },
      select: SESSION_SELECT,
    });

    return this.toResponse(session);
  }

  /** Finished sessions of the last `days` days, from the most recent to the oldest. */
  async history(userId: string, days?: number) {
    const safeDays = Math.min(
      Math.max(Math.trunc(days ?? HISTORY_DEFAULT_DAYS), 1),
      HISTORY_MAX_DAYS,
    );
    const since = new Date(Date.now() - safeDays * MS_PER_DAY);
    const rows = await this.prisma.studySession.findMany({
      where: { userId, endedAt: { not: null }, startedAt: { gte: since } },
      select: SESSION_SELECT,
      orderBy: { startedAt: 'desc' },
      take: HISTORY_MAX_ROWS,
    });
    return rows.map((row) => this.toResponse(row));
  }

  /** Logs a session that was not timed (forgot to start it). */
  async createManual(userId: string, dto: CreateManualSessionDto) {
    const start = new Date(dto.startedAt);
    const end = new Date(dto.endedAt);
    const problem = validateSessionWindow(start, end, new Date());
    if (problem) throw new BadRequestException(problem);

    const task = dto.taskId
      ? await this.assertTaskOwnership(userId, dto.taskId)
      : null;
    if (dto.areaId) await this.assertAreaExists(userId, dto.areaId);
    await this.assertNoOverlap(userId, start, end);

    const session = await this.prisma.studySession.create({
      data: {
        userId,
        startedAt: start,
        endedAt: end,
        taskId: dto.taskId ?? null,
        areaId: dto.areaId ?? task?.areaId ?? null,
        note: dto.note ?? null,
        focusRating: dto.focusRating ?? null,
        isManual: true,
      },
      select: SESSION_SELECT,
    });
    return this.toResponse(session);
  }

  /** Fixes times, note or concentration of an already finished session. */
  async update(userId: string, id: string, dto: UpdateStudySessionDto) {
    const existing = await this.prisma.studySession.findFirst({
      where: { id, userId },
      select: { id: true, startedAt: true, endedAt: true },
    });
    if (!existing) {
      throw new NotFoundException(
        `Study session not found or you don't have access.`,
      );
    }
    if (!existing.endedAt) {
      throw new ConflictException('Stop the session before editing it.');
    }

    const start = dto.startedAt ? new Date(dto.startedAt) : existing.startedAt;
    const end = dto.endedAt ? new Date(dto.endedAt) : existing.endedAt;
    const problem = validateSessionWindow(start, end, new Date());
    if (problem) throw new BadRequestException(problem);
    await this.assertNoOverlap(userId, start, end, id);

    const session = await this.prisma.studySession.update({
      where: { id, userId },
      data: {
        startedAt: start,
        endedAt: end,
        ...(dto.note !== undefined ? { note: dto.note } : {}),
        ...(dto.focusRating !== undefined
          ? { focusRating: dto.focusRating }
          : {}),
      },
      select: SESSION_SELECT,
    });
    return this.toResponse(session);
  }

  async remove(userId: string, id: string): Promise<{ ok: true }> {
    // deleteMany with { id, userId, endedAt: not null }: never deletes a
    // session of another user, nor one still running (that one
    // gets stopped, not deleted).
    const result = await this.prisma.studySession.deleteMany({
      where: { id, userId, endedAt: { not: null } },
    });
    if (result.count === 0) {
      throw new NotFoundException(
        `Study session not found, not yours, or still running.`,
      );
    }
    return { ok: true };
  }

  /**
   * Called by the frontend every HEARTBEAT_INTERVAL_MS (see
   * StudySessionProvider.tsx) while a session is active. It is just a
   * "still here" that updates lastHeartbeatAt. Always filtered by
   * { id, userId, endedAt: null } (never touches another user's session
   * and never revives a closed one).
   *
   * An already "forgotten" session (no contact for longer than
   * STALE_SESSION_THRESHOLD_MS) is NOT revived by a late heartbeat:
   * it is closed here and answers 404, just as getActive() would. Previously the
   * result depended on which of the two requests arrived first when coming back
   * from a locked phone. Exception: if the frontend says it is still
   * inside a planned focus block (plannedEndAt, plus a margin), the
   * session continues. It is the "started a Pomodoro and locked the screen" case.
   */
  async heartbeat(
    userId: string,
    id: string,
    dto: HeartbeatStudySessionDto = {},
  ): Promise<{ ok: true }> {
    const active = await this.prisma.studySession.findFirst({
      where: { id, userId, endedAt: null },
      select: { id: true, startedAt: true, lastHeartbeatAt: true, note: true },
    });
    if (!active) {
      throw new NotFoundException(
        `Study session not found, not yours, or already stopped.`,
      );
    }

    const plannedEnd = dto.plannedEndAt
      ? clampPlannedEnd(active.startedAt, new Date(dto.plannedEndAt))
      : null;
    if (this.isStale(active, plannedEnd)) {
      await this.closeStale(userId, active);
      throw new NotFoundException(
        `Study session not found, not yours, or already stopped.`,
      );
    }

    const result = await this.prisma.studySession.updateMany({
      where: { id, userId, endedAt: null },
      data: { lastHeartbeatAt: new Date() },
    });
    if (result.count === 0) {
      throw new NotFoundException(
        `Study session not found, not yours, or already stopped.`,
      );
    }
    return { ok: true };
  }

  /**
   * +1 distraction on the user's ACTIVE session. Atomic (increment) so two
   * consecutive clicks are never lost; limit so a script does not fill the
   * counter. Returns the new total.
   */
  async recordDistraction(
    userId: string,
    id: string,
  ): Promise<{ distractionCount: number }> {
    // Nothing updated with the session active = cap reached: returns the total.
    await this.prisma.studySession.updateMany({
      where: {
        id,
        userId,
        endedAt: null,
        distractionCount: { lt: MAX_DISTRACTIONS_PER_SESSION },
      },
      data: { distractionCount: { increment: 1 } },
    });
    const session = await this.prisma.studySession.findFirst({
      where: { id, userId },
      select: { distractionCount: true, endedAt: true },
    });
    if (!session || session.endedAt !== null) {
      throw new NotFoundException(
        `Study session not found, not yours, or already stopped.`,
      );
    }
    return { distractionCount: session.distractionCount };
  }

  async getActive(userId: string) {
    // Same reason as in start(): an "active" session without a heartbeat for
    // a long time must not keep showing as active just because
    // nobody stopped it, see the long comment on
    // STALE_SESSION_THRESHOLD_MS above.
    await this.autoCloseIfStale(userId);

    const session = await this.prisma.studySession.findFirst({
      where: { userId, endedAt: null },
      select: SESSION_SELECT,
    });
    return session ? this.toResponse(session) : null;
  }

  /**
   * Aggregates ALL finished sessions of the user into a 7 (weekday)
   * x 6 (4h block) grid, in Lisbon time. The sum per weekday
   * x start hour runs in Postgres (weekdayHourTotalsSql, at most 168
   * rows); here the hours are only grouped into HOUR_BUCKET_SIZE blocks and the
   * full grid is filled (empty cells at 0).
   */
  async getHeatmap(userId: string): Promise<HeatmapCell[]> {
    const rows = await this.prisma.$queryRaw<WeekdayHourRow[]>(
      weekdayHourTotalsSql(userId),
    );

    const grid = new Map<
      string,
      { totalMinutes: number; sessionCount: number }
    >();

    for (const row of rows) {
      const hourBucket = Math.floor(Number(row.hour) / HOUR_BUCKET_SIZE);
      const key = `${Number(row.dayOfWeek)}:${hourBucket}`;
      const cell = grid.get(key) ?? { totalMinutes: 0, sessionCount: 0 };
      cell.totalMinutes += secondsToMinutes(row.totalSeconds);
      cell.sessionCount += Number(row.sessionCount);
      grid.set(key, cell);
    }

    const result: HeatmapCell[] = [];
    for (let dayOfWeek = 0; dayOfWeek < DAYS_PER_WEEK; dayOfWeek++) {
      for (let hourBucket = 0; hourBucket < HOUR_BUCKET_COUNT; hourBucket++) {
        const cell = grid.get(`${dayOfWeek}:${hourBucket}`);
        result.push({
          dayOfWeek,
          hourBucket,
          totalMinutes: cell ? Math.round(cell.totalMinutes) : 0,
          sessionCount: cell?.sessionCount ?? 0,
        });
      }
    }

    return result;
  }

  /**
   * Per-day totals for the last `days` days (today included) - powers the
   * frontend's activity heatmap/streak widget. Unlike getHeatmap() above
   * (day-of-week x hour-of-day, all-time), this is calendar-day x total
   * minutes, for a fixed recent window - a different shape for a
   * different question ("was I consistent lately" vs "when do I usually
   * study"). Bounded by the `days` window (default ~12 weeks), so it still
   * reads the window's sessions and sums them in JS.
   */
  async getDailyTotals(userId: string, days: number) {
    // Window in Lisbon days (the server runs in UTC on Render).
    const firstDay = addUtcDays(getLisbonNow().today, -(days - 1));
    const since = lisbonDayBounds(toDateKey(firstDay)).start;

    const sessions = await this.prisma.studySession.findMany({
      where: { userId, endedAt: { not: null }, startedAt: { gte: since } },
      select: { startedAt: true, endedAt: true },
    });

    const totalsByDay = new Map<string, number>();
    for (const session of sessions) {
      if (!session.endedAt) continue; // already filtered by the where, just for TS
      const dayKey = toLisbonDateKey(session.startedAt);
      const minutes =
        (session.endedAt.getTime() - session.startedAt.getTime()) /
        MS_PER_MINUTE;
      totalsByDay.set(
        dayKey,
        (totalsByDay.get(dayKey) ?? 0) + Math.max(0, minutes),
      );
    }

    const result: { date: string; totalMinutes: number }[] = [];
    for (let i = 0; i < days; i++) {
      const dayKey = toDateKey(addUtcDays(firstDay, i));
      result.push({
        date: dayKey,
        totalMinutes: Math.round(totalsByDay.get(dayKey) ?? 0),
      });
    }

    return result;
  }

  /**
   * Distractions per hour of day / Area / task effort, over the finished
   * sessions of the last `days` days (Lisbon days). See
   * aggregateDistractionStats for the rules (minimum sample, denominators).
   */
  async getDistractionStats(
    userId: string,
    days: number = DISTRACTION_STATS_DEFAULT_DAYS,
  ): Promise<DistractionStats> {
    const firstDay = addUtcDays(getLisbonNow().today, -(days - 1));
    const since = lisbonDayBounds(toDateKey(firstDay)).start;

    const sessions = await this.prisma.studySession.findMany({
      where: { userId, endedAt: { not: null }, startedAt: { gte: since } },
      select: {
        startedAt: true,
        endedAt: true,
        distractionCount: true,
        area: { select: { id: true, name: true, colorHex: true } },
        task: {
          select: {
            effort: true,
            area: { select: { id: true, name: true, colorHex: true } },
          },
        },
      },
    });

    return aggregateDistractionStats(
      sessions.map((session) => ({
        startedAt: session.startedAt,
        endedAt: session.endedAt,
        distractionCount: session.distractionCount,
        area: session.area ?? session.task?.area ?? null,
        task: session.task ? { effort: session.task.effort } : null,
      })),
      days,
    );
  }

  /**
   * Total study time per Area, across every finished session ever logged
   * - powers TimeByAreaCard.tsx on the Dashboard ("where does my study
   * time actually go"). A session's Area is resolved as
   * `session.areaId ?? session.task?.areaId` - the Focus start form lets
   * you pick a Task OR an Area OR both (see StudySessionWidget.tsx), so a
   * session started against a specific Task but with no Area explicitly
   * chosen still counts toward that Task's own course instead of being
   * silently dropped from the breakdown.
   *
   * The SUM/COUNT per Area runs in Postgres (areaTotalsSql, COALESCE of the
   * session Area and the task Area), one row per Area instead of one row
   * per session ever logged. Throttled in the controller.
   */
  async getTimeByArea(userId: string): Promise<AreaTimeBreakdown[]> {
    const rows = await this.prisma.$queryRaw<AreaTotalRow[]>(
      areaTotalsSql(userId),
    );

    return rows
      .map((row) => ({
        areaId: row.areaId ?? null,
        areaName: row.areaId ? (row.areaName ?? NO_AREA_NAME) : NO_AREA_NAME,
        areaColorHex: row.areaId ? (row.areaColorHex ?? null) : null,
        totalMinutes: Math.round(secondsToMinutes(row.totalSeconds)),
        sessionCount: Number(row.sessionCount),
      }))
      .sort((a, b) => b.totalMinutes - a.totalMinutes);
  }

  /**
   * Streak = consecutive calendar days (up to and including today) with at
   * least one finished study session, walked day by day from the first
   * ever session. Deliberately computed fresh from raw session data every
   * call: no separate "streak" table to keep in sync, the session history
   * is already the single source of truth and freezes are fully determined
   * by it (see FREEZE_EARN_INTERVAL_DAYS/FREEZE_MAX_BANKED). Postgres only
   * returns the distinct Lisbon days (activeLisbonDaysSql, sorted), one row
   * per study day instead of one per session; walkStreak stays in JS.
   *
   * Today is never treated as a "miss" even with zero activity so far -
   * the day isn't over yet. That's what `atRisk` communicates to the
   * frontend instead: "no freeze needed yet, but nothing logged today".
   */
  async getStreak(userId: string): Promise<StudyStreak> {
    const [dayRows, freezes] = await Promise.all([
      this.prisma.$queryRaw<ActiveDayRow[]>(activeLisbonDaysSql(userId)),
      // Requested rest days (StreakFreeze): they bridge the streak.
      this.prisma.streakFreeze.findMany({
        where: { userId },
        select: { dateKey: true },
      }),
    ]);
    const frozenDays = new Set(freezes.map((f) => f.dateKey));
    const todayKey = toDateKey(getLisbonNow().today);
    const restDayToday = frozenDays.has(todayKey);

    // Lisbon days, not UTC: a session at 00:30 Lisbon time in summer
    // counted for the previous day and could break the streak. YYYY-MM-DD
    // sorts as text, so the first one is the day of the first session.
    const dayKeys = dayRows.map((row) => row.dayKey).sort();
    const activeDays = new Set(dayKeys);

    if (activeDays.size === 0) {
      return {
        currentStreak: 0,
        longestStreak: 0,
        freezesAvailable: 0,
        freezesUsedTotal: 0,
        activeToday: false,
        atRisk: false,
        restDayToday,
      };
    }

    const { currentStreak, longestStreak, freezesAvailable, freezesUsedTotal } =
      walkStreak(activeDays, dayKeys[0], todayKey, frozenDays);

    return {
      currentStreak,
      longestStreak,
      freezesAvailable,
      freezesUsedTotal,
      activeToday: activeDays.has(todayKey),
      atRisk: currentStreak > 0 && !activeDays.has(todayKey) && !restDayToday,
      restDayToday,
    };
  }

  /**
   * Finds this user's active session (if any) and, when it's gone quiet
   * for longer than STALE_SESSION_THRESHOLD_MS, closes it as if it had
   * been stopped at the last moment it was actually known to be running
   * (lastHeartbeatAt, falling back to startedAt for a session that never
   * got a single heartbeat). Closing it AT that timestamp rather than
   * "now" is the whole point: it keeps the heatmap/streak/daily-totals
   * honest instead of crediting Rodrigo with however many hours passed
   * before he happened to reopen the app.
   *
   * Deliberately a plain lazy check on the two call sites that matter
   * (start, getActive) instead of a cron/scheduled job: no extra
   * infrastructure for a single-user volume where "next time the app is
   * opened" is soon enough.
   */
  private async autoCloseIfStale(userId: string): Promise<void> {
    const active = await this.prisma.studySession.findFirst({
      where: { userId, endedAt: null },
      select: { id: true, startedAt: true, lastHeartbeatAt: true, note: true },
    });
    if (!active || !this.isStale(active, null)) return;
    await this.closeStale(userId, active);
  }

  // No contact for longer than STALE_SESSION_THRESHOLD_MS and, if there is a
  // planned block, its end plus the same margin has already passed.
  private isStale(
    active: { startedAt: Date; lastHeartbeatAt: Date | null },
    plannedEnd: Date | null,
  ): boolean {
    const now = Date.now();
    const lastSeenAt = active.lastHeartbeatAt ?? active.startedAt;
    if (now - lastSeenAt.getTime() < STALE_SESSION_THRESHOLD_MS) return false;
    if (plannedEnd && now - plannedEnd.getTime() < STALE_SESSION_THRESHOLD_MS) {
      return false;
    }
    return true;
  }

  // Closes at the last instant the session was known to be running
  // (not "now", nor the end of the planned block: that only keeps the session alive),
  // never beyond the MAX_SESSION_MINUTES limit of the other writes.
  private async closeStale(
    userId: string,
    active: {
      id: string;
      startedAt: Date;
      lastHeartbeatAt: Date | null;
      note: string | null;
    },
  ): Promise<void> {
    const lastSeenAt = active.lastHeartbeatAt ?? active.startedAt;
    await this.prisma.studySession.update({
      where: { id: active.id, userId },
      data: {
        endedAt: clampToMaxSession(active.startedAt, lastSeenAt),
        note: active.note ?? AUTO_CLOSE_NOTE,
      },
    });
  }

  // Two sessions of the same user cannot overlap (it would corrupt the
  // heatmap and the totals). `ignoreId` excludes the session itself when editing it.
  private async assertNoOverlap(
    userId: string,
    start: Date,
    end: Date,
    ignoreId?: string,
  ) {
    const clash = await this.prisma.studySession.findFirst({
      where: {
        userId,
        ...(ignoreId ? { id: { not: ignoreId } } : {}),
        startedAt: { lt: end },
        OR: [{ endedAt: { gt: start } }, { endedAt: null }],
      },
      select: { id: true },
    });
    if (clash) {
      throw new ConflictException(
        'This overlaps another study session. Adjust the times.',
      );
    }
  }

  private assertTaskOwnership(userId: string, taskId: string) {
    return assertTaskOwned(this.prisma, userId, taskId, {
      select: { id: true, areaId: true },
    });
  }

  // Official Area OR private to this user (see areas/area-access.ts).
  private assertAreaExists(userId: string, areaId: string) {
    return assertAreaAccessible(this.prisma, userId, areaId);
  }

  private toResponse(session: SessionWithRelations) {
    const durationSeconds = session.endedAt
      ? Math.max(
          0,
          Math.round(
            (session.endedAt.getTime() - session.startedAt.getTime()) /
              MS_PER_SECOND,
          ),
        )
      : null;

    return { ...session, durationSeconds };
  }
}

// Seconds coming from $queryRaw (float8, or BigInt/Decimal if the cast is missing)
// to minutes in JS.
function secondsToMinutes(seconds: unknown): number {
  return (Number(seconds ?? 0) * MS_PER_SECOND) / MS_PER_MINUTE;
}

function clampToMaxSession(startedAt: Date, endedAt: Date): Date {
  return new Date(
    Math.min(endedAt.getTime(), startedAt.getTime() + MAX_SESSION_MS),
  );
}

// Block end given by the frontend: invalid or before the start = ignored;
// never beyond the longest block that can be planned.
function clampPlannedEnd(startedAt: Date, plannedEnd: Date): Date | null {
  if (Number.isNaN(plannedEnd.getTime())) return null;
  if (plannedEnd.getTime() <= startedAt.getTime()) return null;
  return new Date(
    Math.min(plannedEnd.getTime(), startedAt.getTime() + MAX_PLANNED_FOCUS_MS),
  );
}
