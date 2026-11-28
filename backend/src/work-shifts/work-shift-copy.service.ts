import { toDateKey } from '../common/date-key.util';
import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { addUtcDays, parseDateKey } from '../common/date-key.util';
import { CopyWeekDto } from './dto/copy-week.dto';
import {
  planWeekCopy,
  ShiftDraft,
  ShiftSource,
} from './work-shift-copy.planner';
import {
  SHIFT_SELECT,
  toShiftView,
  WorkShiftView,
} from './work-shifts.service';
import {
  DAYS_PER_WEEK,
  MAX_SHIFTS_PER_USER,
  WEEK_START_DAY,
} from './work-shifts.constants';

export interface CopyWeekResult {
  created: WorkShiftView[];
  // Already in the destination with the same location, day and hours.
  skipped: number;
  // Skipped because they fall on a fixed day off of the location.
  dayOffSkipped: number;
  // How many one-off shifts the source week had.
  sourceCount: number;
}

const COPY_FIELDS = {
  commitmentId: true,
  label: true,
  bufferMinutes: true,
  date: true,
  dayOfWeek: true,
  startMinutes: true,
  endMinutes: true,
  address: true,
  commuteMode: true,
} as const;

@Injectable()
export class WorkShiftCopyService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Copies the one-off shifts of a week to another week ('one-off')
   * or fixes them as weekly ('fixed'). Shifts that are already weekly are
   * not copied: they already apply to every week.
   */
  async copyWeek(userId: string, dto: CopyWeekDto): Promise<CopyWeekResult> {
    const fromWeekStart = this.parseWeekStart(
      dto.fromWeekStart,
      'fromWeekStart',
    );
    const toWeekStart = this.resolveTarget(dto, fromWeekStart);

    const rows = await this.prisma.workShift.findMany({
      where: {
        userId,
        date: {
          gte: fromWeekStart,
          lt: addUtcDays(fromWeekStart, DAYS_PER_WEEK),
        },
      },
      select: COPY_FIELDS,
    });
    const sources: ShiftSource[] = rows.flatMap((row) =>
      row.date ? [{ ...row, date: row.date }] : [],
    );

    const existing = await this.loadExisting(userId, dto, toWeekStart);
    const daysOffByCommitment = await this.loadDaysOff(userId, sources);
    const plan = planWeekCopy(
      dto.mode,
      sources,
      existing,
      { fromWeekStart, toWeekStart },
      daysOffByCommitment,
    );

    await this.assertRoomFor(userId, plan.toCreate.length);

    // Transaction: the week is copied entirely or nothing is copied.
    const created = await this.prisma.$transaction(
      plan.toCreate.map((draft) =>
        this.prisma.workShift.create({
          data: {
            userId,
            commitmentId: draft.commitmentId,
            label: draft.label,
            bufferMinutes: draft.bufferMinutes,
            dayOfWeek: draft.dayOfWeek,
            date: draft.dateKey ? parseDateKey(draft.dateKey) : null,
            // Fixing a week: the pattern applies from that week on, not
            // backwards (it does not appear in old weeks of the schedule).
            startsOn: draft.dayOfWeek !== null ? fromWeekStart : null,
            startMinutes: draft.startMinutes,
            endMinutes: draft.endMinutes,
            address: draft.address,
            commuteMode: draft.commuteMode,
          },
          select: SHIFT_SELECT,
        }),
      ),
    );

    return {
      created: created.map(toShiftView),
      skipped: plan.skipped,
      dayOffSkipped: plan.dayOffSkipped,
      sourceCount: sources.length,
    };
  }

  // For 'fixed' the destination is "every week": the source week serves
  // as reference and there is no destination week.
  private resolveTarget(dto: CopyWeekDto, fromWeekStart: Date): Date {
    if (dto.mode === 'fixed') return fromWeekStart;
    if (!dto.toWeekStart) {
      throw new BadRequestException('toWeekStart is required to copy a week.');
    }
    const toWeekStart = this.parseWeekStart(dto.toWeekStart, 'toWeekStart');
    if (toWeekStart.getTime() === fromWeekStart.getTime()) {
      throw new BadRequestException('Pick a different week to copy into.');
    }
    return toWeekStart;
  }

  private parseWeekStart(key: string, field: string): Date {
    const date = parseDateKey(key);
    if (Number.isNaN(date.getTime()) || date.getUTCDay() !== WEEK_START_DAY) {
      throw new BadRequestException(`${field} must be a valid Monday.`);
    }
    return date;
  }

  // Shifts already in the destination, in the same format as the drafts.
  private async loadExisting(
    userId: string,
    dto: CopyWeekDto,
    toWeekStart: Date,
  ): Promise<ShiftDraft[]> {
    const where =
      dto.mode === 'fixed'
        ? { userId, dayOfWeek: { not: null } }
        : {
            userId,
            date: {
              gte: toWeekStart,
              lt: addUtcDays(toWeekStart, DAYS_PER_WEEK),
            },
          };
    const rows = await this.prisma.workShift.findMany({
      where,
      select: COPY_FIELDS,
    });
    return rows.map((row) => ({
      commitmentId: row.commitmentId,
      label: row.label,
      bufferMinutes: row.bufferMinutes,
      dayOfWeek: row.dayOfWeek,
      dateKey: row.date ? toDateKey(row.date) : null,
      startMinutes: row.startMinutes,
      endMinutes: row.endMinutes,
      address: row.address,
      commuteMode: row.commuteMode,
    }));
  }

  // Fixed days off of the locations used by the source shifts (owner only).
  private async loadDaysOff(
    userId: string,
    sources: ShiftSource[],
  ): Promise<Map<string, number[]>> {
    const ids = [
      ...new Set(
        sources.flatMap((s) => (s.commitmentId ? [s.commitmentId] : [])),
      ),
    ];
    if (ids.length === 0) return new Map();
    const rows = await this.prisma.commitment.findMany({
      where: { userId, id: { in: ids } },
      select: { id: true, daysOff: true },
    });
    return new Map(rows.map((row) => [row.id, row.daysOff]));
  }

  private async assertRoomFor(userId: string, toAdd: number): Promise<void> {
    const total = await this.prisma.workShift.count({ where: { userId } });
    if (total + toAdd > MAX_SHIFTS_PER_USER) {
      throw new BadRequestException(
        `You can store at most ${MAX_SHIFTS_PER_USER} work shifts. Delete old ones first.`,
      );
    }
  }
}
