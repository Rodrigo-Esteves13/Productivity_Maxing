import { BadRequestException } from '@nestjs/common';
import { ProgressStatus } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';

// Task dependencies: a task can wait for ANOTHER task of the same
// user (Task.blockedByTaskId). While the other is not completed the task
// stays locked (isBlocked); completing the other unlocks it automatically.

// How many links of the chain are followed looking for cycles (real chains are
// short; the limit keeps an already stored cycle from hanging the request).
export const MAX_BLOCKER_CHAIN = 25;

/**
 * Validates the blocker chosen for `taskId` (undefined for new tasks):
 * it must be a task of the user, not itself, and must not close a cycle.
 * Returns whether the blocker is still not completed.
 */
export async function assertBlockerValid(
  prisma: PrismaService,
  userId: string,
  taskId: string | undefined,
  blockerId: string,
): Promise<{ blockerOpen: boolean }> {
  if (taskId && blockerId === taskId) {
    throw new BadRequestException('A task cannot wait for itself.');
  }
  const blocker = await prisma.task.findFirst({
    where: { id: blockerId, userId },
    select: { progressStatus: true, blockedByTaskId: true },
  });
  if (!blocker) throw new BadRequestException('Blocking task not found.');

  let nextId: string | null = blocker.blockedByTaskId;
  for (let hops = 0; taskId && nextId && hops < MAX_BLOCKER_CHAIN; hops++) {
    if (nextId === taskId) {
      throw new BadRequestException('Tasks cannot wait for each other.');
    }
    const next = await prisma.task.findFirst({
      where: { id: nextId, userId },
      select: { blockedByTaskId: true },
    });
    nextId = next?.blockedByTaskId ?? null;
  }
  return { blockerOpen: blocker.progressStatus !== ProgressStatus.COMPLETED };
}

/**
 * When one or several tasks are completed, unlocks the user tasks that
 * were waiting for them.
 */
export async function unblockDependents(
  prisma: PrismaService,
  userId: string,
  taskIds: string | string[],
): Promise<number> {
  const ids = Array.isArray(taskIds) ? taskIds : [taskIds];
  if (ids.length === 0) return 0;
  const result = await prisma.task.updateMany({
    where: { userId, blockedByTaskId: { in: ids }, isBlocked: true },
    data: { isBlocked: false },
  });
  return result.count;
}
