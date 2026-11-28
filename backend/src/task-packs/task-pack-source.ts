import { NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';

// Fields of an owner task that are copied into a pack item.
const PACK_SOURCE_SELECT = {
  id: true,
  title: true,
  date: true,
  weightPercentage: true,
  effort: true,
  dateCertainty: true,
  availableFrom: true,
  isBlocked: true,
  submissionDate: true,
  areaId: true,
  area: { select: { name: true, ownerId: true } },
  taskType: { select: { key: true } },
  academicType: { select: { key: true } },
} satisfies Prisma.TaskSelect;

export type PackSourceTask = Prisma.TaskGetPayload<{
  select: typeof PACK_SOURCE_SELECT;
}>;

/** Only the owner's own tasks (IDOR): ids of others give 404. */
export async function findOwnPackSources(
  prisma: PrismaService,
  ownerId: string,
  taskIds: string[],
): Promise<PackSourceTask[]> {
  const tasks = await prisma.task.findMany({
    where: { userId: ownerId, id: { in: taskIds } },
    select: PACK_SOURCE_SELECT,
  });
  if (tasks.length !== taskIds.length) {
    throw new NotFoundException('Some of those tasks were not found.');
  }
  return tasks;
}

export function packItemFromTask(t: PackSourceTask, position: number) {
  return {
    position,
    title: t.title,
    dueDate: t.date,
    weightPercentage: t.weightPercentage,
    // Only official Areas are the same for everyone; the id of a personal
    // Area never leaves the owner account.
    areaId: t.area.ownerId === null ? t.areaId : null,
    areaName: t.area.name,
    taskType: t.taskType.key,
    academicType: t.academicType?.key ?? null,
    // The same for the whole class group: how much work it takes, whether the date is
    // already set, when the brief is released and whether it cannot be started yet.
    effort: t.effort,
    dateCertainty: t.dateCertainty,
    availableFrom: t.availableFrom,
    isBlocked: t.isBlocked,
    // Two phases (submit and then present): the same for the class group.
    submissionDate: t.submissionDate,
    // So the owner can publish changes later (see
    // TaskPackSyncService.publish).
    sourceTaskId: t.id,
  };
}
