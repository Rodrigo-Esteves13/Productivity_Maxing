import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { GradeAggregation, Prisma, ClassGroupRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ClassGroupAccessService } from './class-group-access.service';
import { MAX_PRIVATE_AREAS_PER_USER } from '../areas/areas.constants';
import {
  MAX_PERIODS_PER_PROGRAM,
  MAX_PROGRAMS_PER_USER,
} from '../academic-programs/academic-programs.constants';
import { LONG_TRANSACTION_TIMEOUT_MS } from '../common/time.constants';

// Limits of a shared degree (a real degree stays far below).
export const MAX_CLASS_GROUP_PROGRAMS = 10;
export const MAX_SNAPSHOT_PERIODS = 20;
export const MAX_SNAPSHOT_COURSES = 200;

export interface ProgramSnapshotComponent {
  name: string;
  weightPercentage: number;
  aggregation: GradeAggregation;
  bestOfCount: number | null;
  expectedEntries: number | null;
}

export interface ProgramSnapshotCourse {
  name: string;
  colorHex: string;
  credits: number | null;
  components: ProgramSnapshotComponent[];
}

export interface ProgramSnapshot {
  gradeScale: string;
  roundFinalGrade: boolean;
  periods: {
    name: string;
    startDate: string;
    endDate: string | null;
    roundFinalGrade: boolean | null;
    courses: ProgramSnapshotCourse[];
  }[];
}

/** Groups the assessment components by semester and course (no grades). */
export function buildSnapshot(
  program: { gradeScale: string; roundFinalGrade: boolean },
  periods: {
    id: string;
    name: string;
    startDate: Date;
    endDate: Date | null;
    roundFinalGrade: boolean | null;
  }[],
  components: (ProgramSnapshotComponent & {
    periodId: string;
    area: { name: string; colorHex: string; credits: number | null };
  })[],
  // Semester courses without components (tasks only): included empty.
  extraCourses: {
    periodId: string | null;
    area: { name: string; colorHex: string; credits: number | null };
  }[] = [],
): ProgramSnapshot {
  return {
    gradeScale: program.gradeScale,
    roundFinalGrade: program.roundFinalGrade,
    periods: periods.map((period) => {
      const courses = new Map<string, ProgramSnapshotCourse>();
      for (const c of components.filter((x) => x.periodId === period.id)) {
        const course = courses.get(c.area.name) ?? {
          name: c.area.name,
          colorHex: c.area.colorHex,
          credits: c.area.credits,
          components: [],
        };
        course.components.push({
          name: c.name,
          weightPercentage: c.weightPercentage,
          aggregation: c.aggregation,
          bestOfCount: c.bestOfCount,
          expectedEntries: c.expectedEntries,
        });
        courses.set(c.area.name, course);
      }
      for (const extra of extraCourses.filter(
        (x) => x.periodId === period.id,
      )) {
        if (!courses.has(extra.area.name)) {
          courses.set(extra.area.name, {
            name: extra.area.name,
            colorHex: extra.area.colorHex,
            credits: extra.area.credits,
            components: [],
          });
        }
      }
      return {
        name: period.name,
        startDate: period.startDate.toISOString(),
        endDate: period.endDate?.toISOString() ?? null,
        roundFinalGrade: period.roundFinalGrade,
        courses: [...courses.values()],
      };
    }),
  };
}

/**
 * Degree shared in the class group: whoever already set up Grades with all the
 * semesters shares the structure and classmates import it with one click.
 * It is a copy: nothing done afterwards (grades, changes) passes from one
 * side to the other.
 */
@Injectable()
export class ClassGroupProgramsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ClassGroupAccessService,
  ) {}

  async list(userId: string, classGroupId: string) {
    await this.access.requireMember(userId, classGroupId);
    const rows = await this.prisma.classGroupProgram.findMany({
      where: { classGroupId },
      select: {
        id: true,
        name: true,
        snapshot: true,
        createdAt: true,
        sharedById: true,
        sharedBy: { select: { name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      sharedById: row.sharedById,
      sharedByName: row.sharedBy.name,
      createdAt: row.createdAt,
      snapshot: row.snapshot as unknown as ProgramSnapshot,
    }));
  }

  async share(userId: string, classGroupId: string, programId: string) {
    await this.access.requireMember(userId, classGroupId);
    const program = await this.prisma.academicProgram.findFirst({
      where: { id: programId, userId },
      select: {
        name: true,
        gradeScale: true,
        roundFinalGrade: true,
        periods: {
          select: {
            id: true,
            name: true,
            startDate: true,
            endDate: true,
            roundFinalGrade: true,
          },
          orderBy: { startDate: 'asc' },
        },
      },
    });
    if (!program) throw new NotFoundException('Program not found.');
    if (program.periods.length > MAX_SNAPSHOT_PERIODS) {
      throw new BadRequestException('This program has too many periods.');
    }
    const count = await this.prisma.classGroupProgram.count({
      where: { classGroupId },
    });
    if (count >= MAX_CLASS_GROUP_PROGRAMS) {
      throw new BadRequestException(
        `A class can have at most ${MAX_CLASS_GROUP_PROGRAMS} shared programs.`,
      );
    }
    const components = await this.prisma.gradeComponent.findMany({
      where: { userId, periodId: { in: program.periods.map((p) => p.id) } },
      select: {
        periodId: true,
        name: true,
        weightPercentage: true,
        aggregation: true,
        bestOfCount: true,
        expectedEntries: true,
        area: { select: { name: true, colorHex: true, credits: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    const taskCourses = await this.prisma.task.findMany({
      where: { userId, periodId: { in: program.periods.map((p) => p.id) } },
      distinct: ['periodId', 'areaId'],
      select: {
        periodId: true,
        area: { select: { name: true, colorHex: true, credits: true } },
      },
    });
    const snapshot = buildSnapshot(
      program,
      program.periods,
      components,
      taskCourses,
    );
    const courses = snapshot.periods.reduce((n, p) => n + p.courses.length, 0);
    if (courses > MAX_SNAPSHOT_COURSES) {
      throw new BadRequestException('This program has too many courses.');
    }
    return this.prisma.classGroupProgram.create({
      data: {
        classGroupId,
        sharedById: userId,
        name: program.name.slice(0, 120),
        snapshot: snapshot as unknown as Prisma.InputJsonValue,
      },
      select: { id: true },
    });
  }

  async remove(userId: string, classGroupId: string, linkId: string) {
    const membership = await this.access.requireMember(userId, classGroupId);
    const row = await this.prisma.classGroupProgram.findFirst({
      where: { id: linkId, classGroupId },
      select: { sharedById: true },
    });
    if (!row) throw new NotFoundException('Shared program not found.');
    if (
      row.sharedById !== userId &&
      membership.role !== ClassGroupRole.REPRESENTATIVE
    ) {
      throw new ForbiddenException('Only who shared it or the class rep.');
    }
    await this.prisma.classGroupProgram.delete({ where: { id: linkId } });
  }

  /**
   * Creates in the requester's Grades a new program with the semesters, the
   * courses (reuses an own course with the same name) and the components.
   * All in one transaction: either everything stays or nothing does.
   */
  async import(userId: string, classGroupId: string, linkId: string) {
    await this.access.requireMember(userId, classGroupId);
    const row = await this.prisma.classGroupProgram.findFirst({
      where: { id: linkId, classGroupId },
      select: { name: true, snapshot: true },
    });
    if (!row) throw new NotFoundException('Shared program not found.');
    const snapshot = row.snapshot as unknown as ProgramSnapshot;

    const ownAreas = await this.prisma.area.findMany({
      where: { ownerId: userId },
      select: { id: true, name: true },
    });
    const areaByName = new Map(
      ownAreas.map((a) => [a.name.trim().toLowerCase(), a.id]),
    );

    await this.assertImportFitsLimits(
      userId,
      snapshot,
      areaByName,
      ownAreas.length,
    );

    return this.prisma.$transaction(
      async (tx) => {
        const program = await tx.academicProgram.create({
          data: {
            userId,
            name: row.name,
            gradeScale: snapshot.gradeScale,
            roundFinalGrade: snapshot.roundFinalGrade,
          },
          select: { id: true },
        });
        let courses = 0;
        for (const period of snapshot.periods) {
          const created = await tx.academicPeriod.create({
            data: {
              programId: program.id,
              name: period.name,
              startDate: new Date(period.startDate),
              endDate: period.endDate ? new Date(period.endDate) : null,
              roundFinalGrade: period.roundFinalGrade,
            },
            select: { id: true },
          });
          for (const course of period.courses) {
            const key = course.name.trim().toLowerCase();
            let areaId = areaByName.get(key);
            if (!areaId) {
              const area = await tx.area.create({
                data: {
                  name: course.name,
                  colorHex: course.colorHex,
                  credits: course.credits,
                  ownerId: userId,
                },
                select: { id: true },
              });
              areaId = area.id;
              areaByName.set(key, areaId);
            }
            await tx.gradeComponent.createMany({
              data: course.components.map((c) => ({
                userId,
                areaId: areaId,
                periodId: created.id,
                name: c.name,
                weightPercentage: c.weightPercentage,
                aggregation: c.aggregation,
                bestOfCount: c.bestOfCount,
                expectedEntries: c.expectedEntries,
              })),
              skipDuplicates: true,
            });
            courses += 1;
          }
        }
        return {
          programId: program.id,
          periods: snapshot.periods.length,
          courses,
        };
      },
      { timeout: LONG_TRANSACTION_TIMEOUT_MS },
    );
  }

  /**
   * The import skips the normal caps (areas, programs, periods), so it
   * checks them before opening the transaction: existing private Areas plus
   * the new ones, one new program and the periods of the snapshot.
   */
  private async assertImportFitsLimits(
    userId: string,
    snapshot: ProgramSnapshot,
    areaByName: Map<string, string>,
    ownAreaCount: number,
  ) {
    const newAreaKeys = new Set<string>();
    for (const period of snapshot.periods) {
      for (const course of period.courses) {
        const key = course.name.trim().toLowerCase();
        if (!areaByName.has(key)) newAreaKeys.add(key);
      }
    }
    if (ownAreaCount + newAreaKeys.size > MAX_PRIVATE_AREAS_PER_USER) {
      throw new BadRequestException(
        'Importing this program would exceed your subject limit.',
      );
    }
    if (snapshot.periods.length > MAX_PERIODS_PER_PROGRAM) {
      throw new BadRequestException('This program has too many periods.');
    }
    const programs = await this.prisma.academicProgram.count({
      where: { userId },
    });
    if (programs >= MAX_PROGRAMS_PER_USER) {
      throw new BadRequestException('You have reached your program limit.');
    }
  }
}
