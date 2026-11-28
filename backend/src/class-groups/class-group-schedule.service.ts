import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ClassGroupAccessService } from './class-group-access.service';
import { addUtcDays, getLisbonNow, toDateKey } from '../common/date-key.util';

// How many days of the shared timetable are shown and how many are copied.
export const CLASS_GROUP_SCHEDULE_VIEW_DAYS = 14;
export const CLASS_GROUP_SCHEDULE_COPY_DAYS = 180;
// Cap on classes copied at once (a full semester stays well below).
export const CLASS_GROUP_SCHEDULE_MAX_COPY = 600;

export interface ClassGroupScheduleClass {
  subject: string;
  date: string;
  startMinutes: number;
  endMinutes: number;
  location: string | null;
  /** How many sharing members have this class. */
  sharedBy: number;
  /** Already in my timetable (same course, day and time). */
  inMine: boolean;
}

interface OccurrenceRow {
  userId: string;
  subject: string;
  date: Date;
  startMinutes: number;
  endMinutes: number;
  location: string | null;
  professor: string | null;
}

const slotKey = (
  o: Pick<OccurrenceRow, 'subject' | 'date' | 'startMinutes' | 'endMinutes'>,
) =>
  `${o.subject.trim().toLowerCase()}|${toDateKey(o.date)}|${o.startMinutes}|${o.endMinutes}`;

/** Merges identical classes (same course, day and time) from several members. */
export function mergeSharedClasses(
  rows: OccurrenceRow[],
  mine: Set<string>,
): ClassGroupScheduleClass[] {
  const bySlot = new Map<string, { row: OccurrenceRow; users: Set<string> }>();
  for (const row of rows) {
    const key = slotKey(row);
    const slot = bySlot.get(key) ?? { row, users: new Set<string>() };
    slot.users.add(row.userId);
    bySlot.set(key, slot);
  }
  return [...bySlot.entries()]
    .map(([key, { row, users }]) => ({
      subject: row.subject,
      date: toDateKey(row.date),
      startMinutes: row.startMinutes,
      endMinutes: row.endMinutes,
      location: row.location,
      sharedBy: users.size,
      inMine: mine.has(key),
    }))
    .sort(
      (a, b) => a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes,
    );
}

/**
 * Class group timetable: each member chooses whether to share their classes
 * (off by default, not everyone has the same courses). Shows only course,
 * day, time and room, never who shared. Whoever did not import the .ics can
 * copy a course into their own timetable.
 */
@Injectable()
export class ClassGroupScheduleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ClassGroupAccessService,
  ) {}

  private async sharerIds(classGroupId: string): Promise<string[]> {
    const rows = await this.prisma.classGroupMember.findMany({
      where: { classGroupId, shareSchedule: true },
      select: { userId: true },
    });
    return rows.map((r) => r.userId);
  }

  async get(userId: string, classGroupId: string) {
    await this.access.requireMember(userId, classGroupId);
    const [me, sharers] = await Promise.all([
      this.prisma.classGroupMember.findUnique({
        where: { classGroupId_userId: { classGroupId, userId } },
        select: { shareSchedule: true },
      }),
      this.sharerIds(classGroupId),
    ]);
    const { today } = getLisbonNow();
    const until = addUtcDays(today, CLASS_GROUP_SCHEDULE_VIEW_DAYS);
    const select = {
      userId: true,
      subject: true,
      date: true,
      startMinutes: true,
      endMinutes: true,
      location: true,
      professor: true,
    } as const;
    const [shared, mine] = await Promise.all([
      sharers.length === 0
        ? Promise.resolve([] as OccurrenceRow[])
        : this.prisma.classOccurrence.findMany({
            // A class that a classmate marked as having no teacher is not shown or copied.
            where: {
              userId: { in: sharers },
              date: { gte: today, lt: until },
              cancelled: false,
            },
            select,
          }),
      this.prisma.classOccurrence.findMany({
        where: { userId, date: { gte: today, lt: until } },
        select,
      }),
    ]);
    return {
      sharing: me?.shareSchedule ?? false,
      sharers: sharers.length,
      classes: mergeSharedClasses(shared, new Set(mine.map(slotKey))),
    };
  }

  async setSharing(userId: string, classGroupId: string, share: boolean) {
    await this.access.requireMember(userId, classGroupId);
    await this.prisma.classGroupMember.update({
      where: { classGroupId_userId: { classGroupId, userId } },
      data: { shareSchedule: share },
    });
    return { sharing: share };
  }

  /**
   * Copies the upcoming classes of a course (from sharing members) into the
   * requester's timetable. Fixed externalUid per class: copying again does
   * not duplicate, and an .ics imported later coexists with these.
   */
  async copySubject(userId: string, classGroupId: string, subject: string) {
    await this.access.requireMember(userId, classGroupId);
    const sharers = (await this.sharerIds(classGroupId)).filter(
      (id) => id !== userId,
    );
    const { today } = getLisbonNow();
    const rows = sharers.length
      ? await this.prisma.classOccurrence.findMany({
          where: {
            userId: { in: sharers },
            subject: { equals: subject, mode: 'insensitive' },
            cancelled: false,
            date: {
              gte: today,
              lt: addUtcDays(today, CLASS_GROUP_SCHEDULE_COPY_DAYS),
            },
          },
          select: {
            userId: true,
            subject: true,
            date: true,
            startMinutes: true,
            endMinutes: true,
            location: true,
            professor: true,
          },
          orderBy: { date: 'asc' },
        })
      : [];
    if (rows.length === 0) {
      throw new BadRequestException(
        'Nobody in this class shares that subject.',
      );
    }
    const unique = new Map<string, OccurrenceRow>();
    for (const row of rows) {
      if (!unique.has(slotKey(row))) unique.set(slotKey(row), row);
    }
    const toCopy = [...unique.entries()].slice(
      0,
      CLASS_GROUP_SCHEDULE_MAX_COPY,
    );
    await this.prisma.$transaction(
      toCopy.map(([key, row]) => {
        const externalUid = `turma:${classGroupId}:${key}`;
        const data = {
          date: row.date,
          startMinutes: row.startMinutes,
          endMinutes: row.endMinutes,
          subject: row.subject,
          location: row.location,
          professor: row.professor,
        };
        return this.prisma.classOccurrence.upsert({
          where: { userId_externalUid: { userId, externalUid } },
          create: { userId, externalUid, ...data },
          update: data,
        });
      }),
    );
    return { copied: toCopy.length };
  }
}
