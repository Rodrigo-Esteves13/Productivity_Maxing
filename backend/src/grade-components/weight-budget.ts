import { roundTo } from '../common/round.util';
import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

// Normal or transaction client (tasks.service validates the weight inside the
// transaction with the user lock, B-42).
type WeightDb = Pick<Prisma.TransactionClient, 'task' | 'gradeComponent'>;

// A course (Area) in a period is worth 100% of the final grade. Graded tasks
// and grade components (exam, seminars, participation...) share
// that budget: the sum of the weights can never exceed it.
export const MAX_COURSE_WEIGHT_PERCENT = 100;

// Margin for floating point errors (33.3 + 33.3 + 33.4).
export const WEIGHT_EPSILON = 0.001;

export interface WeightScope {
  userId: string;
  areaId: string;
  periodId: string | null;
  // Excluded from the sum: the task/component being edited.
  excludeTaskId?: string;
  // Tasks that will be deleted next (package import in replace mode).
  excludeTaskIds?: string[];
  excludeComponentId?: string;
}

function excludedTaskFilter(scope: WeightScope) {
  const ids = [
    ...(scope.excludeTaskId ? [scope.excludeTaskId] : []),
    ...(scope.excludeTaskIds ?? []),
  ];
  return ids.length > 0 ? { id: { notIn: ids } } : {};
}

/** Weight already assigned in the course+period (tasks with weight + components). */
export async function loadUsedWeight(
  prisma: WeightDb,
  scope: WeightScope,
): Promise<number> {
  const [tasks, components] = await Promise.all([
    prisma.task.findMany({
      where: {
        userId: scope.userId,
        areaId: scope.areaId,
        periodId: scope.periodId,
        weightPercentage: { not: null },
        ...excludedTaskFilter(scope),
      },
      select: {
        title: true,
        weightPercentage: true,
        recurrenceFrequency: true,
      },
    }),
    prisma.gradeComponent.aggregate({
      _sum: { weightPercentage: true },
      where: {
        userId: scope.userId,
        areaId: scope.areaId,
        ...(scope.periodId ? { periodId: scope.periodId } : {}),
        ...(scope.excludeComponentId
          ? { id: { not: scope.excludeComponentId } }
          : {}),
      },
    }),
  ]);

  // A recurring series (same title) counts its weight ONCE: each
  // new occurrence copies the weight of the previous one, summing all would
  // always exceed 100%.
  let taskTotal = 0;
  const seriesWeight = new Map<string, number>();
  for (const task of tasks) {
    const weight = task.weightPercentage ?? 0;
    if (task.recurrenceFrequency) {
      seriesWeight.set(
        task.title,
        Math.max(seriesWeight.get(task.title) ?? 0, weight),
      );
    } else {
      taskTotal += weight;
    }
  }
  for (const weight of seriesWeight.values()) taskTotal += weight;

  return taskTotal + (components._sum.weightPercentage ?? 0);
}

export interface AreaWeightScope {
  userId: string;
  periodId: string | null;
  // Without areaIds: all courses with some weight in the period.
  areaIds?: string[];
}

/**
 * Weight already assigned per course in a period, in 3 groupBy instead of
 * loadUsedWeight per course (B-36). Same rules as loadUsedWeight: a
 * recurring series (same title) counts the largest weight ONCE, and the
 * components are only filtered by period when there is a period.
 */
export async function loadUsedWeightByArea(
  prisma: WeightDb,
  scope: AreaWeightScope,
): Promise<Map<string, number>> {
  const areaFilter = scope.areaIds ? { areaId: { in: scope.areaIds } } : {};
  const taskWhere = {
    userId: scope.userId,
    periodId: scope.periodId,
    weightPercentage: { not: null },
    ...areaFilter,
  };
  const [singleTasks, seriesTasks, components] = await Promise.all([
    prisma.task.groupBy({
      by: ['areaId'],
      where: { ...taskWhere, recurrenceFrequency: null },
      _sum: { weightPercentage: true },
    }),
    prisma.task.groupBy({
      by: ['areaId', 'title'],
      where: { ...taskWhere, recurrenceFrequency: { not: null } },
      _max: { weightPercentage: true },
    }),
    prisma.gradeComponent.groupBy({
      by: ['areaId'],
      where: {
        userId: scope.userId,
        ...(scope.periodId ? { periodId: scope.periodId } : {}),
        ...areaFilter,
      },
      _sum: { weightPercentage: true },
    }),
  ]);

  const used = new Map<string, number>();
  const add = (areaId: string, weight: number | null) =>
    used.set(areaId, (used.get(areaId) ?? 0) + (weight ?? 0));
  for (const row of singleTasks) add(row.areaId, row._sum.weightPercentage);
  for (const row of seriesTasks) add(row.areaId, row._max.weightPercentage);
  for (const row of components) add(row.areaId, row._sum.weightPercentage);
  return used;
}

/** Throws 400 if `weight` would push the course over 100%. */
export async function assertWeightFits(
  prisma: WeightDb,
  scope: WeightScope,
  weight: number | null | undefined,
): Promise<void> {
  if (!weight || weight <= 0) return;
  const used = await loadUsedWeight(prisma, scope);
  const remaining = Math.max(0, MAX_COURSE_WEIGHT_PERCENT - used);
  if (weight > remaining + WEIGHT_EPSILON) {
    throw new BadRequestException(
      `This course already has ${roundTo(used)}% of the final grade assigned. Only ${roundTo(remaining)}% is left.`,
    );
  }
}
