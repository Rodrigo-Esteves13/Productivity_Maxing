import { NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';

export const TASK_NOT_FOUND_MESSAGE = `Task not found or you don't have access.`;

type TaskShape = Pick<Prisma.TaskFindFirstArgs, 'select' | 'include'>;

/**
 * Single definition of "is the task mine?" (model of areas/area-access.ts).
 * Throws 404 (never 403) if the task does not exist OR belongs to another user, with the
 * same message in both cases. `shape` accepts Prisma select/include.
 */
export async function assertTaskOwned<T extends TaskShape = object>(
  prisma: Pick<PrismaService, 'task'>,
  userId: string,
  taskId: string,
  shape?: T,
): Promise<Prisma.TaskGetPayload<T>> {
  const task = await prisma.task.findFirst({
    where: { id: taskId, userId },
    ...(shape ?? {}),
  });
  if (!task) throw new NotFoundException(TASK_NOT_FOUND_MESSAGE);
  return task as unknown as Prisma.TaskGetPayload<T>;
}
