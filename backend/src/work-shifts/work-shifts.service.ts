import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type CommuteMode } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  addUtcDays,
  diffUtcDays,
  parseDateKey,
  toDateKey,
} from '../common/date-key.util';
import {
  CreateWorkShiftDto,
  CreateWorkShiftsDto,
} from './dto/create-work-shifts.dto';
import { UpdateWorkShiftDto } from './dto/update-work-shift.dto';
import { MAX_RANGE_DAYS, MAX_SHIFTS_PER_USER } from './work-shifts.constants';
import { isDayOff } from './days-off.util';
import { ptHolidayKeysBetween } from '../common/pt-holidays.util';
import {
  resolveRecurringDay,
  type ExceptionRule,
  type SkipReason,
} from './schedule-exceptions.util';

export const SHIFT_SELECT = {
  id: true,
  dayOfWeek: true,
  date: true,
  startsOn: true,
  startMinutes: true,
  endMinutes: true,
  bufferMinutes: true,
  label: true,
  address: true,
  commuteMode: true,
  commitmentId: true,
  commitment: {
    select: {
      name: true,
      commuteMinutes: true,
      daysOff: true,
      endsOn: true,
      address: true,
      commuteMode: true,
      worksOnHolidays: true,
    },
  },
} satisfies Prisma.WorkShiftSelect;

type ShiftRow = Prisma.WorkShiftGetPayload<{ select: typeof SHIFT_SELECT }>;

export interface WorkShiftView {
  id: string;
  dayOfWeek: number | null;
  date: Date | null;
  startsOn: Date | null;
  startMinutes: number;
  endMinutes: number;
  commitmentId: string | null;
  label: string | null;
  bufferMinutes: number;
  // Address (of the location, or of the one-off event itself) and means of transport
  // for the day itinerary. null = unknown / the user's.
  address: string | null;
  commuteMode: CommuteMode | null;
}

// What the API returns for a shift: name and commute already resolved from
// the location (when it exists), so the client does not repeat the rule.
export function toShiftView(shift: ShiftRow): WorkShiftView {
  return {
    id: shift.id,
    dayOfWeek: shift.dayOfWeek,
    date: shift.date,
    startsOn: shift.startsOn,
    startMinutes: shift.startMinutes,
    endMinutes: shift.endMinutes,
    commitmentId: shift.commitmentId,
    label: shift.commitment?.name ?? shift.label,
    bufferMinutes: shift.commitment?.commuteMinutes ?? shift.bufferMinutes,
    address: shift.commitment ? shift.commitment.address : shift.address,
    commuteMode: shift.commitment
      ? shift.commitment.commuteMode
      : shift.commuteMode,
  };
}

// A shift already expanded to a concrete day. `shiftId` points to the
// original record (recurring or one-off), which is what DELETE uses.
export interface WorkShiftOccurrence {
  shiftId: string;
  commitmentId: string | null;
  date: string; // YYYY-MM-DD
  startMinutes: number;
  endMinutes: number;
  bufferMinutes: number;
  label: string | null;
  isRecurring: boolean;
  address: string | null;
  commuteMode: CommuteMode | null;
  // Exception that changed this day (new time or day off), to undo it.
  exceptionId: string | null;
  // Shift at another time only on that day (ScheduleException RETIME).
  retimed: boolean;
  // Only with includeSkipped: the shift does not happen (day off/vacation or holiday).
  skipped: SkipReason | null;
}

@Injectable()
export class WorkShiftsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string): Promise<WorkShiftView[]> {
    const rows = await this.prisma.workShift.findMany({
      where: { userId },
      select: SHIFT_SELECT,
      orderBy: [{ dayOfWeek: 'asc' }, { date: 'asc' }, { startMinutes: 'asc' }],
    });
    return rows.map(toShiftView);
  }

  async createMany(
    userId: string,
    dto: CreateWorkShiftsDto,
  ): Promise<WorkShiftView[]> {
    dto.shifts.forEach((shift, index) =>
      this.assertValidNewShift(shift, index),
    );
    const daysOffByCommitment = await this.assertCommitmentsOwned(
      userId,
      dto.shifts.map((s) => s.commitmentId),
    );

    // Fixed day off: a WEEKLY shift on a location day off is skipped (never
    // created). One-off ones always stay: picking a concrete date is a deliberate
    // swap of the day off.
    const shifts = dto.shifts.filter(
      (shift) =>
        !(
          shift.commitmentId &&
          isDayOff(
            daysOffByCommitment.get(shift.commitmentId),
            shift.dayOfWeek ?? null,
          )
        ),
    );
    if (shifts.length === 0) return [];

    const existing = await this.prisma.workShift.count({ where: { userId } });
    if (existing + shifts.length > MAX_SHIFTS_PER_USER) {
      throw new BadRequestException(
        `You can store at most ${MAX_SHIFTS_PER_USER} work shifts. Delete old ones first.`,
      );
    }

    // Transaction: either all go in or none, so a request with an invalid
    // shift in the middle never leaves half the week saved.
    const rows = await this.prisma.$transaction(
      shifts.map((shift) =>
        this.prisma.workShift.create({
          data: {
            userId,
            commitmentId: shift.commitmentId ?? null,
            dayOfWeek: shift.dayOfWeek ?? null,
            date: shift.date ? parseDateKey(shift.date) : null,
            startsOn:
              shift.dayOfWeek !== undefined && shift.startsOn
                ? parseDateKey(shift.startsOn)
                : null,
            startMinutes: shift.startMinutes,
            endMinutes: shift.endMinutes,
            bufferMinutes: shift.bufferMinutes ?? 0,
            label: shift.label?.trim() || null,
            address: shift.address?.trim() || null,
            commuteMode: shift.commuteMode ?? null,
          },
          select: SHIFT_SELECT,
        }),
      ),
    );
    return rows.map(toShiftView);
  }

  async update(
    userId: string,
    id: string,
    dto: UpdateWorkShiftDto,
  ): Promise<WorkShiftView> {
    if (dto.dayOfWeek !== undefined && dto.date !== undefined) {
      throw new BadRequestException(
        'Send either dayOfWeek (weekly) or date (one-off), not both.',
      );
    }

    const current = await this.prisma.workShift.findFirst({
      where: { id, userId },
      select: {
        startMinutes: true,
        endMinutes: true,
        dayOfWeek: true,
        commitment: { select: { daysOff: true } },
      },
    });
    if (!current) throw this.notFound();

    // Validates the FINAL result (new fields over the current ones): sending
    // only `endMinutes` cannot leave the shift ending before it starts.
    const startMinutes = dto.startMinutes ?? current.startMinutes;
    const endMinutes = dto.endMinutes ?? current.endMinutes;
    if (startMinutes >= endMinutes) {
      throw new BadRequestException(
        'Start time must be before end time. Split overnight shifts into two entries.',
      );
    }
    // Days off of the FINAL location (the new one, if changed; null = standalone, no days off) and
    // FINAL weekday (switching to a one-off date nulls the weekly one).
    const targetDaysOff =
      dto.commitmentId === undefined
        ? current.commitment?.daysOff
        : dto.commitmentId === null
          ? undefined
          : (await this.assertCommitmentsOwned(userId, [dto.commitmentId])).get(
              dto.commitmentId,
            );
    const finalWeekday =
      dto.date !== undefined ? null : (dto.dayOfWeek ?? current.dayOfWeek);
    if (isDayOff(targetDaysOff, finalWeekday)) {
      throw new BadRequestException(
        'That weekday is a fixed day off at this place. Remove it from the days off first.',
      );
    }

    const { count } = await this.prisma.workShift.updateMany({
      where: { id, userId },
      data: {
        startMinutes,
        endMinutes,
        ...(dto.bufferMinutes !== undefined && {
          bufferMinutes: dto.bufferMinutes,
        }),
        ...(dto.label !== undefined && { label: dto.label.trim() || null }),
        ...(dto.address !== undefined && {
          address: dto.address.trim() || null,
        }),
        ...(dto.commuteMode !== undefined && { commuteMode: dto.commuteMode }),
        ...(dto.commitmentId !== undefined && {
          commitmentId: dto.commitmentId,
        }),
        // Switching the recurrence nulls the other half ("exactly one" rule).
        ...(dto.dayOfWeek !== undefined && {
          dayOfWeek: dto.dayOfWeek,
          date: null,
        }),
        ...(dto.startsOn !== undefined && {
          startsOn: dto.startsOn === null ? null : parseDateKey(dto.startsOn),
        }),
        // A one-off shift has no recurrence start.
        ...(dto.date !== undefined && {
          date: parseDateKey(dto.date),
          dayOfWeek: null,
          startsOn: null,
        }),
      },
    });
    if (count === 0) throw this.notFound();

    const updated = await this.prisma.workShift.findFirst({
      where: { id, userId },
      select: SHIFT_SELECT,
    });
    if (!updated) throw this.notFound();
    return toShiftView(updated);
  }

  async remove(userId: string, id: string): Promise<void> {
    // deleteMany with userId in the where: another user's id returns
    // count 0, indistinguishable from "does not exist" (no IDOR, no enumeration).
    const { count } = await this.prisma.workShift.deleteMany({
      where: { id, userId },
    });
    if (count === 0) throw this.notFound();
  }

  /**
   * Expands recurring and one-off shifts to each day of the range
   * (inclusive). Used by the weekly view, StudyPlanService and the
   * Google Calendar sync.
   */
  async expandRange(
    userId: string,
    fromKey: string,
    toKey: string,
    // Only the weekly grid wants to see the shifts that do not happen (struck through,
    // so they can be restored); the study plan and Google Calendar do not.
    { includeSkipped = false }: { includeSkipped?: boolean } = {},
  ): Promise<WorkShiftOccurrence[]> {
    const from = parseDateKey(fromKey);
    const to = parseDateKey(toKey);
    const spanDays = diffUtcDays(from, to) + 1;
    if (Number.isNaN(spanDays) || spanDays < 1 || spanDays > MAX_RANGE_DAYS) {
      throw new BadRequestException(
        `Date range must cover between 1 and ${MAX_RANGE_DAYS} days.`,
      );
    }

    const [rows, exceptionRows] = await Promise.all([
      this.prisma.workShift.findMany({
        where: {
          userId,
          OR: [{ dayOfWeek: { not: null } }, { date: { gte: from, lte: to } }],
        },
        select: SHIFT_SELECT,
      }),
      this.prisma.scheduleException.findMany({
        where: { userId, startsOn: { lte: to }, endsOn: { gte: from } },
        // Most recent first: that is the one that applies on overlap.
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    const shifts = rows.map((row) => ({ row, view: toShiftView(row) }));
    const rules: ExceptionRule[] = exceptionRows.map((e) => ({
      id: e.id,
      kind: e.kind,
      shiftId: e.shiftId,
      commitmentId: e.commitmentId,
      startsOn: toDateKey(e.startsOn),
      endsOn: toDateKey(e.endsOn),
      startMinutes: e.startMinutes,
      endMinutes: e.endMinutes,
    }));
    const holidays = ptHolidayKeysBetween(fromKey, toKey);

    const occurrences: WorkShiftOccurrence[] = [];
    for (let i = 0; i < spanDays; i++) {
      const day = addUtcDays(from, i);
      const key = toDateKey(day);
      const weekday = day.getUTCDay();

      for (const { row, view } of shifts) {
        // Location fixed day off: the weekly shift does not apply on that day (it stays
        // stored, applies again if the day off is removed).
        // Before startsOn the weekly shift has not started yet.
        const matchesRecurring =
          row.dayOfWeek === weekday &&
          (row.startsOn === null || row.startsOn <= day) &&
          !isDayOff(row.commitment?.daysOff, weekday) &&
          // After the last day of the contract the weekly shift ends.
          !(row.commitment?.endsOn && row.commitment.endsOn < day);
        const matchesOneOff = row.date !== null && toDateKey(row.date) === key;
        if (!matchesRecurring && !matchesOneOff) continue;

        // Exceptions and holidays only affect weekly shifts: a one-off one is
        // edited directly.
        const resolved = matchesRecurring
          ? resolveRecurringDay(
              {
                id: row.id,
                commitmentId: row.commitmentId,
                startMinutes: view.startMinutes,
                endMinutes: view.endMinutes,
                // Standalone shift (no location): without the option, stays as usual.
                worksOnHolidays: row.commitment?.worksOnHolidays ?? true,
              },
              key,
              rules,
              holidays,
            )
          : null;
        if (resolved?.skipped && !includeSkipped) continue;

        occurrences.push({
          shiftId: view.id,
          commitmentId: view.commitmentId,
          date: key,
          startMinutes: resolved?.startMinutes ?? view.startMinutes,
          endMinutes: resolved?.endMinutes ?? view.endMinutes,
          bufferMinutes: view.bufferMinutes,
          label: view.label,
          isRecurring: row.dayOfWeek !== null,
          address: view.address,
          commuteMode: view.commuteMode,
          exceptionId: resolved?.exceptionId ?? null,
          retimed: resolved?.retimed ?? false,
          skipped: resolved?.skipped ?? null,
        });
      }
    }

    return occurrences.sort(
      (a, b) => a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes,
    );
  }

  private notFound(): NotFoundException {
    return new NotFoundException(
      `Work shift not found or you don't have access.`,
    );
  }

  // Another user's commitmentId must fail as "does not exist".
  // Returns the fixed days off of each location (id -> days), for whoever needs them.
  private async assertCommitmentsOwned(
    userId: string,
    commitmentIds: (string | undefined)[],
  ): Promise<Map<string, number[]>> {
    const unique = [
      ...new Set(commitmentIds.filter((id): id is string => !!id)),
    ];
    if (unique.length === 0) return new Map();

    const owned = await this.prisma.commitment.findMany({
      where: { userId, id: { in: unique } },
      select: { id: true, daysOff: true },
    });
    if (owned.length !== unique.length) {
      throw new NotFoundException(
        `Commitment not found or you don't have access.`,
      );
    }
    return new Map(owned.map((c) => [c.id, c.daysOff]));
  }

  // Prisma cannot express "exactly one of two fields" in the schema, so
  // the rule lives here, at the entry of each write.
  private assertValidNewShift(shift: CreateWorkShiftDto, index: number): void {
    const hasWeekday = shift.dayOfWeek !== undefined;
    const hasDate = shift.date !== undefined;
    const row = `Shift ${index + 1}`;

    if (hasWeekday === hasDate) {
      throw new BadRequestException(
        `${row}: send either dayOfWeek (weekly) or date (one-off), not both or neither.`,
      );
    }
    if (shift.startMinutes >= shift.endMinutes) {
      throw new BadRequestException(
        `${row}: start time must be before end time. Split overnight shifts into two entries.`,
      );
    }
  }
}
