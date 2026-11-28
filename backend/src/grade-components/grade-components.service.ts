import { accessibleAreaWhere } from '../areas/area-access';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  MAX_COMPONENTS_PER_AREA,
  MAX_ENTRIES_PER_COMPONENT,
} from './grade-components.constants';
import type { GradeAggregationKind } from './grade-components.constants';
import { computeComponentGrade } from './grade-component.util';
import {
  MAX_COURSE_WEIGHT_PERCENT,
  assertWeightFits,
  loadUsedWeight,
  loadUsedWeightByArea,
} from './weight-budget';
import {
  CreateGradeComponentDto,
  UpdateGradeComponentDto,
} from './dto/grade-component.dto';
import {
  CreateGradeEntryDto,
  UpdateGradeEntryDto,
} from './dto/grade-entry.dto';
import { isUniqueViolation } from '../common/prisma-errors';
import { runWithUserTaskLock } from '../tasks/user-lock.util';

const COMPONENT_INCLUDE = {
  entries: {
    orderBy: [{ date: 'asc' as const }, { createdAt: 'asc' as const }],
  },
};

interface ComponentRow {
  id: string;
  areaId: string;
  periodId: string;
  name: string;
  weightPercentage: number;
  aggregation: GradeAggregationKind;
  bestOfCount: number | null;
  expectedEntries: number | null;
  entries: {
    id: string;
    label: string | null;
    grade: number;
    date: Date | null;
  }[];
}

@Injectable()
export class GradeComponentsService {
  constructor(private readonly prisma: PrismaService) {}

  private toView(row: ComponentRow) {
    return {
      id: row.id,
      areaId: row.areaId,
      periodId: row.periodId,
      name: row.name,
      weightPercentage: row.weightPercentage,
      aggregation: row.aggregation,
      bestOfCount: row.bestOfCount,
      expectedEntries: row.expectedEntries,
      // Already aggregated grade (null while there are no entries).
      grade: computeComponentGrade(
        row.entries.map((e) => e.grade),
        row.aggregation,
        row.bestOfCount,
      ),
      entries: row.entries.map((e) => ({
        id: e.id,
        label: e.label,
        grade: e.grade,
        date: e.date ? e.date.toISOString() : null,
      })),
    };
  }

  private async findOwnedOrThrow(userId: string, id: string) {
    const component = await this.prisma.gradeComponent.findFirst({
      where: { id, userId },
      include: COMPONENT_INCLUDE,
    });
    if (!component) {
      throw new NotFoundException('Grade component not found.');
    }
    return component;
  }

  private assertBestOf(
    aggregation: GradeAggregationKind,
    bestOfCount: number | null | undefined,
  ) {
    if (aggregation === 'BEST_OF' && !bestOfCount) {
      throw new BadRequestException(
        'Choose how many of the best grades count.',
      );
    }
  }

  async list(userId: string, query: { periodId?: string; areaId?: string }) {
    const rows = await this.prisma.gradeComponent.findMany({
      where: {
        userId,
        ...(query.periodId ? { periodId: query.periodId } : {}),
        ...(query.areaId ? { areaId: query.areaId } : {}),
      },
      include: COMPONENT_INCLUDE,
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((row) => this.toView(row as ComponentRow));
  }

  async weightBudget(
    userId: string,
    query: { areaId: string; periodId: string; excludeTaskId?: string },
  ) {
    const used = await loadUsedWeight(this.prisma, {
      userId,
      areaId: query.areaId,
      periodId: query.periodId,
      excludeTaskId: query.excludeTaskId,
    });
    return {
      used,
      remaining: Math.max(0, MAX_COURSE_WEIGHT_PERCENT - used),
      max: MAX_COURSE_WEIGHT_PERCENT,
    };
  }

  // Weight budget of all courses with some weight assigned in the
  // period (tasks or components). Same rule as the 100% limit.
  async weightBudgets(userId: string, periodId: string) {
    // One groupBy per table for the whole period (B-36), instead of one
    // loadUsedWeight per course.
    const usedByArea = await loadUsedWeightByArea(this.prisma, {
      userId,
      periodId,
    });
    const budgets = [...usedByArea.entries()].map(([areaId, used]) => ({
      areaId,
      used,
      remaining: Math.max(0, MAX_COURSE_WEIGHT_PERCENT - used),
    }));
    return { max: MAX_COURSE_WEIGHT_PERCENT, budgets };
  }

  async create(userId: string, dto: CreateGradeComponentDto) {
    const [period, area] = await Promise.all([
      this.prisma.academicPeriod.findFirst({
        where: { id: dto.periodId, program: { userId } },
        select: { id: true },
      }),
      this.prisma.area.findFirst({
        where: { id: dto.areaId, ...accessibleAreaWhere(userId) },
        select: { id: true },
      }),
    ]);
    if (!period) throw new NotFoundException('Period not found or no access.');
    if (!area) throw new NotFoundException('Area not found.');

    const aggregation = dto.aggregation ?? 'AVERAGE';
    this.assertBestOf(aggregation, dto.bestOfCount);

    try {
      // Count, validate the weight and insert with the same per-user lock as
      // tasks (B-42): tasks and components share the course 100%.
      const created = await runWithUserTaskLock(
        this.prisma,
        userId,
        async (tx) => {
          const existing = await tx.gradeComponent.count({
            where: { userId, areaId: dto.areaId, periodId: dto.periodId },
          });
          if (existing >= MAX_COMPONENTS_PER_AREA) {
            throw new BadRequestException(
              `At most ${MAX_COMPONENTS_PER_AREA} grade components per course and period.`,
            );
          }
          await assertWeightFits(
            tx,
            { userId, areaId: dto.areaId, periodId: dto.periodId },
            dto.weightPercentage,
          );
          return tx.gradeComponent.create({
            data: {
              userId,
              areaId: dto.areaId,
              periodId: dto.periodId,
              name: dto.name,
              weightPercentage: dto.weightPercentage,
              aggregation,
              bestOfCount: aggregation === 'BEST_OF' ? dto.bestOfCount : null,
              expectedEntries: dto.expectedEntries ?? null,
            },
            include: COMPONENT_INCLUDE,
          });
        },
      );
      return this.toView(created);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(
          'This course already has a component with that name.',
        );
      }
      throw error;
    }
  }

  async update(userId: string, id: string, dto: UpdateGradeComponentDto) {
    const current = await this.findOwnedOrThrow(userId, id);
    const aggregation = dto.aggregation ?? current.aggregation;
    const bestOfCount =
      dto.bestOfCount !== undefined ? dto.bestOfCount : current.bestOfCount;
    this.assertBestOf(aggregation, bestOfCount);

    // Only validates when the weight goes up (changing just the name must not fail):
    // assertWeightFits ignores a null weight.
    const weightIncreased =
      dto.weightPercentage !== undefined &&
      dto.weightPercentage > current.weightPercentage;

    try {
      // Validate and save with the per-user lock (B-42), as in create().
      const updated = await runWithUserTaskLock(
        this.prisma,
        userId,
        async (tx) => {
          await assertWeightFits(
            tx,
            {
              userId,
              areaId: current.areaId,
              periodId: current.periodId,
              excludeComponentId: id,
            },
            weightIncreased ? dto.weightPercentage : null,
          );
          return tx.gradeComponent.update({
            where: { id, userId },
            data: {
              name: dto.name,
              weightPercentage: dto.weightPercentage,
              aggregation,
              // Outside BEST_OF, N makes no sense: it is cleared.
              bestOfCount: aggregation === 'BEST_OF' ? bestOfCount : null,
              expectedEntries: dto.expectedEntries,
            },
            include: COMPONENT_INCLUDE,
          });
        },
      );
      return this.toView(updated);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(
          'This course already has a component with that name.',
        );
      }
      throw error;
    }
  }

  async remove(userId: string, id: string): Promise<void> {
    await this.findOwnedOrThrow(userId, id);
    await this.prisma.gradeComponent.delete({ where: { id, userId } });
  }

  async addEntry(
    userId: string,
    componentId: string,
    dto: CreateGradeEntryDto,
  ) {
    await this.findOwnedOrThrow(userId, componentId);
    const count = await this.prisma.gradeEntry.count({
      where: { componentId },
    });
    if (count >= MAX_ENTRIES_PER_COMPONENT) {
      throw new BadRequestException(
        `At most ${MAX_ENTRIES_PER_COMPONENT} grades per component.`,
      );
    }
    await this.prisma.gradeEntry.create({
      data: {
        componentId,
        grade: dto.grade,
        label: dto.label || null,
        date: dto.date ? new Date(dto.date) : null,
      },
    });
    return this.toView(await this.findOwnedOrThrow(userId, componentId));
  }

  // Entry, component and owner in a single query (B-44): replaces the
  // component findOwnedOrThrow plus the entry check.
  private entryScope(userId: string, componentId: string, entryId: string) {
    return { id: entryId, componentId, component: { userId } };
  }

  private async assertEntryOwned(
    userId: string,
    componentId: string,
    entryId: string,
  ) {
    const entry = await this.prisma.gradeEntry.findFirst({
      where: this.entryScope(userId, componentId, entryId),
      select: { id: true },
    });
    if (!entry) throw new NotFoundException('Grade entry not found.');
  }

  async updateEntry(
    userId: string,
    componentId: string,
    entryId: string,
    dto: UpdateGradeEntryDto,
  ) {
    await this.assertEntryOwned(userId, componentId, entryId);
    await this.prisma.gradeEntry.update({
      where: this.entryScope(userId, componentId, entryId),
      data: {
        grade: dto.grade,
        label: dto.label === undefined ? undefined : dto.label || null,
        date: dto.date === undefined ? undefined : new Date(dto.date),
      },
    });
    return this.toView(await this.findOwnedOrThrow(userId, componentId));
  }

  async removeEntry(userId: string, componentId: string, entryId: string) {
    await this.assertEntryOwned(userId, componentId, entryId);
    await this.prisma.gradeEntry.delete({
      where: this.entryScope(userId, componentId, entryId),
    });
    return this.toView(await this.findOwnedOrThrow(userId, componentId));
  }
}
