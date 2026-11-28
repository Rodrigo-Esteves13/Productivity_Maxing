import { loadScenarioGradedItems, type GradeScenario } from './grade-scenario';
import { accessibleAreaWhere } from '../areas/area-access';
import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { MAX_PROGRAMS_PER_USER } from './academic-programs.constants';
import { CreateProgramDto } from './dto/create-program.dto';
import { UpdateProgramDto } from './dto/update-program.dto';
import {
  computeCreditWeightedAverage,
  computeCreditsSummary,
  resolveRoundFinalGrade,
} from './grade-average.util';

@Injectable()
export class ProgramsService {
  constructor(private readonly prisma: PrismaService) {}

  findAllForUser(userId: string) {
    return this.prisma.academicProgram.findMany({
      where: { userId },
      orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
    });
  }

  // Used by this service and by PeriodsService to make sure a programId
  // received from the client actually belongs to the authenticated user
  // before using it - defense against IDOR (guessing another user's
  // program UUID), same pattern used across the rest of the app (see
  // comments in tasks.service.ts).
  async findOwnedOrThrow(userId: string, id: string) {
    const program = await this.prisma.academicProgram.findFirst({
      where: { id, userId },
    });
    if (!program) {
      throw new NotFoundException('Program not found or no access.');
    }
    return program;
  }

  /** Refuses to create more programs than the per-user cap. */
  async assertCanAddPrograms(userId: string, extra = 1) {
    const count = await this.prisma.academicProgram.count({
      where: { userId },
    });
    if (count + extra > MAX_PROGRAMS_PER_USER) {
      throw new BadRequestException(
        `You can have at most ${MAX_PROGRAMS_PER_USER} programs.`,
      );
    }
  }

  async create(userId: string, dto: CreateProgramDto) {
    await this.assertCanAddPrograms(userId);
    return this.prisma.academicProgram.create({
      data: {
        userId,
        name: dto.name,
        gradeScale: dto.gradeScale ?? '0-20',
        order: dto.order ?? 0,
        // Omitted (undefined) falls through to the schema default (true).
        roundFinalGrade: dto.roundFinalGrade,
        roundInterimGrades: dto.roundInterimGrades,
      },
    });
  }

  // Also used to archive a program: PATCH { isActive: false }.
  async update(userId: string, id: string, dto: UpdateProgramDto) {
    await this.findOwnedOrThrow(userId, id);
    return this.prisma.academicProgram.update({
      where: { id },
      data: { ...dto },
    });
  }

  /**
   * Hard delete. Blocked if the program has any task left anywhere in it
   * (any period, archived or not) - matches the "never lose data
   * silently" pattern used elsewhere in this app. Only a genuinely empty
   * program (no tasks in any of its periods) can actually be deleted;
   * periods themselves cascade automatically (AcademicPeriod.programId
   * is onDelete: Cascade in the schema).
   *
   * If the user is left without any active program/period afterwards,
   * User.activeProgramId/activePeriodId are cleared automatically
   * (onDelete: SetNull) - the next call to
   * PeriodsService.resolveActivePeriodId() self-heals by creating a new
   * default program+period (or reusing one at the program cap).
   */
  async remove(userId: string, id: string) {
    await this.findOwnedOrThrow(userId, id);

    const taskCount = await this.prisma.task.count({
      where: { period: { programId: id } },
    });
    if (taskCount > 0) {
      throw new ConflictException(
        'This program still has tasks in it. Move or delete those tasks first before deleting the program.',
      );
    }

    return this.prisma.academicProgram.delete({ where: { id, userId } });
  }

  /**
   * Cumulative weighted average: ALL graded tasks from ALL periods of
   * this program, archived included - an archived period still counts
   * towards the whole-program average, it just stops generating
   * notifications/alerts (see the archive rule in periods.service.ts).
   * Two levels (see computeCreditWeightedAverage): per-Area average
   * weighted by Task.weightPercentage, then those averages weighted by
   * Area.credits.
   */
  async getAverage(
    userId: string,
    id: string,
    scenario: GradeScenario = 'real',
  ) {
    const program = await this.findOwnedOrThrow(userId, id);
    // Tasks + seminars/participation (GradeComponent), in the requested scenario.
    const items = await this.programItems(
      id,
      scenario,
      program.roundInterimGrades,
    );
    const areas = await this.prisma.area.findMany({
      where: accessibleAreaWhere(userId),
      select: { id: true, credits: true },
    });
    const result = computeCreditWeightedAverage(
      items,
      areas,
      program.roundFinalGrade,
    );
    return {
      programId: program.id,
      programName: program.name,
      ...result,
    };
  }

  /**
   * ECTS (or equivalent) credits accumulated so far in this program: sums
   * Area.credits for every Area where the weighted average of its graded
   * tasks (across ALL periods, archived included - same "cumulative"
   * scope as getAverage() above) is at/above the scale's pass threshold.
   * See computeCreditsSummary()/getPassThreshold() in grade-average.util.ts
   * for the exact rule - there's no explicit "passing grade" concept
   * stored anywhere yet, so this uses the scale's midpoint as the mark.
   */
  async getCreditsSummary(
    userId: string,
    id: string,
    scenario: GradeScenario = 'real',
  ) {
    const program = await this.findOwnedOrThrow(userId, id);
    const items = await this.programItems(
      id,
      scenario,
      program.roundInterimGrades,
    );
    const areas = await this.prisma.area.findMany({
      where: accessibleAreaWhere(userId),
      select: { id: true, name: true, credits: true },
    });
    return computeCreditsSummary(
      program.id,
      program.name,
      program.gradeScale,
      items,
      areas,
      program.roundFinalGrade,
    );
  }

  /**
   * Comparison between periods of the SAME program - only within this
   * program, never cross-program (comparing a secondary school grade to
   * a university GPA makes no sense, different scales/contexts).
   */
  async getPeriodsComparison(
    userId: string,
    id: string,
    scenario: GradeScenario = 'real',
  ) {
    const program = await this.findOwnedOrThrow(userId, id);
    const periods = await this.prisma.academicPeriod.findMany({
      where: { programId: id },
      orderBy: { startDate: 'asc' },
    });
    const areas = await this.prisma.area.findMany({
      where: accessibleAreaWhere(userId),
      select: { id: true, credits: true },
    });

    const items = await this.programItems(
      id,
      scenario,
      program.roundInterimGrades,
    );

    return periods.map((period) => {
      const shouldRound = resolveRoundFinalGrade(
        program.roundFinalGrade,
        period.roundFinalGrade,
      );
      const result = computeCreditWeightedAverage(
        items.filter((item) => item.periodId === period.id),
        areas,
        shouldRound,
      );
      return {
        periodId: period.id,
        periodName: period.name,
        startDate: period.startDate,
        isArchived: period.isArchived,
        ...result,
      };
    });
  }

  // Tasks + components of all periods of this program (the caller already
  // validated ownership with findOwnedOrThrow). The loader only rounds the real
  // grades, never the ones filled in by the 'plan' scenario.
  private async programItems(
    programId: string,
    scenario: GradeScenario,
    roundInterimGrades: boolean,
  ) {
    return loadScenarioGradedItems(
      this.prisma,
      { period: { programId } },
      { period: { programId } },
      scenario,
      roundInterimGrades,
    );
  }
}
