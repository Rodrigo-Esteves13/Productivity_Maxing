import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { accessibleAreaWhere } from '../areas/area-access';
import {
  buildStudyVsClass,
  type StudyVsClassResult,
} from './study-vs-class.util';
import {
  buildEctsWorkload,
  ECTS_MAX_RANGE_DAYS,
  ectsRangeDays,
  ectsStudyWindow,
  isRealDateKey,
  keepFinishedClasses,
  type EctsWorkloadResult,
} from './ects-workload.util';
import { getLisbonNow, parseDateKey, toDateKey } from '../common/date-key.util';
import { randomUUID } from 'crypto';
import { ImportScheduleDto } from './dto/import-schedule.dto';
import { CreateClassDto, UpdateClassDto } from './dto/class-input.dto';
import { MANUAL_CLASS_UID_PREFIX } from './schedule.constants';
import { EstimateCommuteDto } from './dto/estimate-commute.dto';
import { runWithConcurrencyLimit } from '../common/concurrency.util';
import { DistanceMatrixService } from '../maps/distance-matrix.service';
import {
  summarizeAttendance,
  type SubjectAttendance,
} from './attendance-summary.util';

// Same reasoning as IMPORT_CREATE_CONCURRENCY in tasks.service.ts: N
// independent upserts, fast enough not to be worth a real
// queue, but slow enough sequentially (a
// whole semester timetable easily exceeds 100 rows) to
// benefit from running in controlled parallel.
const IMPORT_UPSERT_CONCURRENCY = 10;

export interface ImportScheduleRowResult {
  row: number;
  success: boolean;
  error?: string;
}

export interface ImportScheduleResult {
  imported: number;
  failed: number;
  // Old classes in the same date range that are no longer in the file
  // (replaced) and were deleted.
  removed: number;
  results: ImportScheduleRowResult[];
}

@Injectable()
export class ScheduleService {
  private readonly logger = new Logger(ScheduleService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly distanceMatrix: DistanceMatrixService,
  ) {}

  async importOccurrences(
    userId: string,
    dto: ImportScheduleDto,
  ): Promise<ImportScheduleResult> {
    const rows = dto.occurrences;

    const results = await runWithConcurrencyLimit(
      rows,
      IMPORT_UPSERT_CONCURRENCY,
      async (row, index): Promise<ImportScheduleRowResult> => {
        if (row.startMinutes >= row.endMinutes) {
          return {
            row: index + 1,
            success: false,
            error: 'startMinutes must be before endMinutes.',
          };
        }

        try {
          await this.prisma.classOccurrence.upsert({
            where: {
              userId_externalUid: { userId, externalUid: row.externalUid },
            },
            create: {
              userId,
              date: new Date(row.date),
              startMinutes: row.startMinutes,
              endMinutes: row.endMinutes,
              subject: row.subject,
              location: row.location,
              professor: row.professor,
              externalUid: row.externalUid,
            },
            // Reimporting updates everything (the class may have changed room,
            // time, or even subject if the faculty reuses the
            // same UID across semesters), never just "create if missing".
            update: {
              date: new Date(row.date),
              startMinutes: row.startMinutes,
              endMinutes: row.endMinutes,
              subject: row.subject,
              location: row.location,
              professor: row.professor,
            },
          });
          return { row: index + 1, success: true };
        } catch (error) {
          this.logger.error(
            `Error importing occurrence (row ${index + 1})`,
            error as Error,
          );
          return {
            row: index + 1,
            success: false,
            error: 'Failed to save this row.',
          };
        }
      },
    );

    const removed = await this.removeStaleOccurrences(userId, rows);

    return {
      imported: results.filter((r) => r.success).length,
      failed: results.filter((r) => !r.success).length,
      removed,
      results,
    };
  }

  /**
   * Importing REPLACES: within the date range of the file, deletes the
   * classes that were already there and that the new file no longer has. Without
   * this, a class that moves from 3h to 4h (the faculty changes the event
   * UID/times) ended up duplicated: the old one + the new one.
   *
   * Only deletes the ones NOT in the file (by externalUid). The ones that
   * remain are updated by the upsert, keeping the same id (and thus the
   * link to the notebook notes, which is SetNull on delete).
   * Outside the file date range nothing is touched: importing only November
   * does not affect October.
   */
  private async removeStaleOccurrences(
    userId: string,
    rows: ImportScheduleDto['occurrences'],
  ): Promise<number> {
    if (rows.length === 0) return 0;

    const times = rows
      .map((row) => new Date(row.date).getTime())
      .filter((t) => Number.isFinite(t));
    if (times.length === 0) return 0;

    const from = new Date(Math.min(...times));
    const to = new Date(Math.max(...times));
    to.setUTCHours(23, 59, 59, 999);

    const result = await this.prisma.classOccurrence.deleteMany({
      where: {
        userId,
        date: { gte: from, lte: to },
        externalUid: { notIn: rows.map((row) => row.externalUid) },
        // Classes created by hand do not come in the .ics: they are never "old".
        NOT: { externalUid: { startsWith: MANUAL_CLASS_UID_PREFIX } },
      },
    });
    if (result.count > 0) {
      this.logger.log(
        `Import replaced the timetable (user ${userId}): ${result.count} old classes removed`,
      );
    }
    return result.count;
  }

  /**
   * Occurrences between two dates (inclusive), for the weekly view and for
   * StudyPlanService to compute free slots. `to` is always the end of the
   * day: a "Monday to Sunday" request must include the last class
   * on Sunday, not stop at midnight of that day.
   */
  async findRange(
    userId: string,
    from: Date,
    to: Date,
    // Classes that did not happen (teacher absent) only matter to the grid, which
    // shows them struck through; the study plan and Google Calendar ignore them.
    { includeCancelled = false }: { includeCancelled?: boolean } = {},
  ) {
    const endOfTo = new Date(to);
    endOfTo.setUTCHours(23, 59, 59, 999);

    return this.prisma.classOccurrence.findMany({
      where: {
        userId,
        date: { gte: from, lte: endOfTo },
        ...(!includeCancelled && { cancelled: false }),
      },
      orderBy: [{ date: 'asc' }, { startMinutes: 'asc' }],
    });
  }

  /**
   * Marks attendance for a class (true/false) or clears the mark (null).
   * updateMany with { id, userId }: another user class does not match and gives 404,
   * without ever revealing whether the id exists.
   */
  async setAttendance(
    userId: string,
    id: string,
    attended: boolean | null,
  ): Promise<{ id: string; attended: boolean | null }> {
    const result = await this.prisma.classOccurrence.updateMany({
      where: { id, userId },
      data: { attended },
    });
    if (result.count === 0) throw new NotFoundException('Class not found.');
    return { id, attended };
  }

  /**
   * Class that did not happen (teacher absent, cancelled) or that did happen after all.
   * The attendance stays stored but does not count while cancelled (the
   * counts filter out cancelled), and comes back as it was if it happened after all.
   */
  async setCancelled(
    userId: string,
    id: string,
    cancelled: boolean,
  ): Promise<{ id: string; cancelled: boolean; attended: boolean | null }> {
    const result = await this.prisma.classOccurrence.updateMany({
      where: { id, userId },
      data: { cancelled },
    });
    if (result.count === 0) throw new NotFoundException('Class not found.');
    const row = await this.prisma.classOccurrence.findFirst({
      where: { id, userId },
      select: { attended: true },
    });
    return { id, cancelled, attended: row?.attended ?? null };
  }

  /** Creates a class by hand (no .ics). */
  async createClass(userId: string, dto: CreateClassDto) {
    if (dto.startMinutes >= dto.endMinutes) {
      throw new BadRequestException('startMinutes must be before endMinutes.');
    }
    return this.prisma.classOccurrence.create({
      data: {
        userId,
        date: parseDateKey(dto.date),
        startMinutes: dto.startMinutes,
        endMinutes: dto.endMinutes,
        subject: dto.subject.trim(),
        location: dto.location?.trim() || null,
        professor: dto.professor?.trim() || null,
        externalUid: `${MANUAL_CLASS_UID_PREFIX}${randomUUID()}`,
      },
    });
  }

  /**
   * Edits a class (manual or imported). Reimporting the .ics restores the fields
   * of an imported class; manually created ones are never touched. 404 if it
   * belongs to another user.
   */
  async updateClass(userId: string, id: string, dto: UpdateClassDto) {
    const current = await this.prisma.classOccurrence.findFirst({
      where: { id, userId },
      select: { startMinutes: true, endMinutes: true },
    });
    if (!current) throw new NotFoundException('Class not found.');
    const startMinutes = dto.startMinutes ?? current.startMinutes;
    const endMinutes = dto.endMinutes ?? current.endMinutes;
    if (startMinutes >= endMinutes) {
      throw new BadRequestException('startMinutes must be before endMinutes.');
    }
    await this.prisma.classOccurrence.updateMany({
      where: { id, userId },
      data: {
        startMinutes,
        endMinutes,
        ...(dto.date !== undefined && { date: parseDateKey(dto.date) }),
        ...(dto.subject !== undefined && { subject: dto.subject.trim() }),
        ...(dto.location !== undefined && {
          location: dto.location.trim() || null,
        }),
        ...(dto.professor !== undefined && {
          professor: dto.professor.trim() || null,
        }),
      },
    });
    return this.prisma.classOccurrence.findFirst({ where: { id, userId } });
  }

  /** Deletes a class only if it belongs to the user. */
  async deleteClass(userId: string, id: string): Promise<{ deleted: number }> {
    const result = await this.prisma.classOccurrence.deleteMany({
      where: { id, userId },
    });
    if (result.count === 0) throw new NotFoundException('Class not found.');
    return { deleted: result.count };
  }

  // End of the day of `to`, never after today (Lisbon): just a copy of the cap.
  private endOfDayCappedAtToday(to: Date): Date {
    const { today } = getLisbonNow();
    const capped = new Date(Math.min(to.getTime(), today.getTime()));
    capped.setUTCHours(23, 59, 59, 999);
    return capped;
  }

  /**
   * Attendance per subject between two dates (inclusive). `to` is capped at
   * today (Lisbon): future classes cannot have attendance yet and would
   * inflate the "unmarked" count.
   */
  async attendanceSummary(
    userId: string,
    from: Date,
    to: Date,
  ): Promise<SubjectAttendance[]> {
    const endOfTo = this.endOfDayCappedAtToday(to);
    const rows = await this.prisma.classOccurrence.groupBy({
      by: ['subject', 'attended'],
      // A cancelled class counts neither as attendance nor as absence.
      where: { userId, date: { gte: from, lte: endOfTo }, cancelled: false },
      _count: { _all: true },
    });
    return summarizeAttendance(rows);
  }

  /**
   * Study hours per course vs class hours held, between two dates
   * (inclusive). Classes link to a course via AreaScheduleLink; study
   * sessions via areaId. Everything filtered by owner.
   */
  async studyVsClass(
    userId: string,
    from: Date,
    to: Date,
  ): Promise<StudyVsClassResult> {
    const endOfTo = this.endOfDayCappedAtToday(to);
    const [classes, sessions, links, areas] = await Promise.all([
      this.prisma.classOccurrence.findMany({
        where: { userId, date: { gte: from, lte: endOfTo }, cancelled: false },
        select: { subject: true, startMinutes: true, endMinutes: true },
      }),
      this.prisma.studySession.findMany({
        where: {
          userId,
          areaId: { not: null },
          startedAt: { gte: from, lte: endOfTo },
          endedAt: { not: null },
        },
        select: { areaId: true, startedAt: true, endedAt: true },
      }),
      this.prisma.areaScheduleLink.findMany({
        where: { userId },
        select: { scheduleSubject: true, areaId: true },
      }),
      this.prisma.area.findMany({
        where: accessibleAreaWhere(userId),
        select: { id: true, name: true, colorHex: true },
      }),
    ]);
    return buildStudyVsClass(
      classes,
      sessions,
      new Map(links.map((l) => [l.scheduleSubject, l.areaId])),
      areas,
    );
  }

  /**
   * Workload per course with credits (ECTS): minutes of classes held
   * (not cancelled, attendance != false) and of finished study between two
   * dates. `to` is capped at today (Lisbon time): future classes have not
   * been held yet. Everything filtered by owner.
   */
  async ectsWorkload(
    userId: string,
    fromKey: string,
    toKey: string,
    periodId?: string,
  ): Promise<EctsWorkloadResult> {
    if (!isRealDateKey(fromKey) || !isRealDateKey(toKey)) {
      throw new BadRequestException('Send "from" and "to" as YYYY-MM-DD.');
    }
    const { today, nowMinutes } = getLisbonNow();
    const todayKey = toDateKey(today);
    const effectiveToKey = toKey > todayKey ? todayKey : toKey;
    if (fromKey > effectiveToKey) return { courses: [], unlinkedSubjects: [] };
    if (ectsRangeDays(fromKey, effectiveToKey) > ECTS_MAX_RANGE_DAYS) {
      throw new BadRequestException(
        `The range cannot exceed ${ECTS_MAX_RANGE_DAYS} days.`,
      );
    }

    // The period must belong to the user (AcademicPeriod has no userId: via program).
    if (periodId) {
      const period = await this.prisma.academicPeriod.findFirst({
        where: { id: periodId, program: { userId } },
        select: { id: true },
      });
      if (!period)
        throw new NotFoundException('Period not found or no access.');
    }

    const window = ectsStudyWindow(fromKey, effectiveToKey);
    const [classRows, sessions, links, areas, hiddenRows, periodTasks] =
      await Promise.all([
        this.prisma.classOccurrence.findMany({
          where: {
            userId,
            date: {
              gte: parseDateKey(fromKey),
              lte: parseDateKey(effectiveToKey),
            },
            cancelled: false,
            OR: [{ attended: true }, { attended: null }],
          },
          select: {
            date: true,
            subject: true,
            startMinutes: true,
            endMinutes: true,
            cancelled: true,
            attended: true,
          },
        }),
        this.prisma.studySession.findMany({
          where: {
            userId,
            areaId: { not: null },
            endedAt: { not: null },
            startedAt: { gte: window.start, lt: window.end },
          },
          select: { areaId: true, startedAt: true, endedAt: true },
        }),
        this.prisma.areaScheduleLink.findMany({
          where: { userId },
          select: { scheduleSubject: true, areaId: true },
        }),
        this.prisma.area.findMany({
          where: {
            AND: [accessibleAreaWhere(userId), { credits: { gt: 0 } }],
          },
          select: { id: true, name: true, credits: true },
        }),
        this.prisma.areaHidden.findMany({
          where: { userId },
          select: { areaId: true },
        }),
        // Same rule as AreasService.findAll (usedInPeriod): the course
        // belongs to the period if the user has a task in it.
        periodId
          ? this.prisma.task.findMany({
              where: { userId, periodId },
              select: { areaId: true },
              distinct: ['areaId'],
            })
          : Promise.resolve([] as Array<{ areaId: string }>),
      ]);

    const classes = keepFinishedClasses(
      classRows.map((row) => ({ ...row, dateKey: toDateKey(row.date) })),
      todayKey,
      nowMinutes,
    );
    const hidden = new Set(hiddenRows.map((h) => h.areaId));
    const periodAreaIds = new Set(periodTasks.map((t) => t.areaId));
    // No period: only courses linked to the timetable or with study in the window.
    const activeAreaIds = new Set<string>([
      ...links.map((l) => l.areaId),
      ...sessions.flatMap((s) => (s.areaId ? [s.areaId] : [])),
    ]);
    const takenAreas = areas.filter(
      (area) =>
        !hidden.has(area.id) &&
        (periodId ? periodAreaIds : activeAreaIds).has(area.id),
    );

    return buildEctsWorkload(
      classes,
      sessions,
      new Map(links.map((l) => [l.scheduleSubject, l.areaId])),
      takenAreas,
      window,
    );
  }

  /**
   * Deletes the user's own classes imported from .ics. Without `range`
   * deletes ALL; with `range` only those between the two dates (inclusive).
   * `where: { userId }` is always the first condition: nothing belonging
   * to another person is ever deleted.
   *
   * Does not touch shifts/workplaces (WorkShift/Commitment), nor
   * subject->course links (AreaScheduleLink). Notebook entries created
   * on a class are NOT deleted: NotebookEntry.classOccurrenceId is SetNull,
   * they only lose the link to the class.
   */
  async deleteOccurrences(
    userId: string,
    range?: { from: Date; to: Date },
  ): Promise<{ deleted: number }> {
    const where: {
      userId: string;
      date?: { gte: Date; lte: Date };
    } = { userId };

    if (range) {
      // Same care as findRange: `to` is the end of the day.
      const endOfTo = new Date(range.to);
      endOfTo.setUTCHours(23, 59, 59, 999);
      where.date = { gte: range.from, lte: endOfTo };
    }

    const result = await this.prisma.classOccurrence.deleteMany({ where });
    this.logger.log(`Aulas apagadas (user ${userId}): ${result.count}`);
    return { deleted: result.count };
  }

  /**
   * Computes the home-campus travel time via Google Maps Distance Matrix and
   * saves homeAddress/campusAddress/commuteMinutes at once on the User. Without
   * GOOGLE_MAPS_API_KEY the DistanceMatrixService returns 503 and the frontend
   * always keeps the manual field as the main path.
   */
  async estimateCommute(userId: string, dto: EstimateCommuteDto) {
    const commuteMinutes = await this.distanceMatrix.getTravelMinutes(
      dto.homeAddress,
      dto.campusAddress,
      dto.mode,
    );

    return this.prisma.user.update({
      where: { id: userId },
      data: {
        homeAddress: dto.homeAddress,
        campusAddress: dto.campusAddress,
        commuteMinutes,
        commuteMode: dto.mode,
      },
      select: {
        homeAddress: true,
        campusAddress: true,
        commuteMinutes: true,
        commuteMode: true,
      },
    });
  }
}
