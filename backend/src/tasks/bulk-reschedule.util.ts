import { FIRM_DATE_WHERE } from '../common/task-readiness.util';
import type { Prisma, PrismaClient } from '@prisma/client';

type TaskDelegateClient = Pick<PrismaClient, '$transaction'> & {
  task: Pick<Prisma.TaskDelegate, 'updateMany'>;
};

/**
 * Moves several tasks of the same user to the same date (BulkRescheduleDto).
 * Same rule as update() for the "postponed Nx" counter: it only counts when the
 * new date is LATER than the old one, hence two updateMany (those moving
 * forward increment postponedCount, those moving back do not). Already completed
 * tasks stay where they are: rescheduling only makes sense for what is left.
 * where always has userId: ids of another user simply do not match.
 */
export async function bulkRescheduleTasks(
  prisma: TaskDelegateClient,
  userId: string,
  ids: string[],
  date: Date,
): Promise<{ count: number }> {
  const scope = {
    id: { in: ids },
    userId,
    progressStatus: { not: 'COMPLETED' as const },
  };
  // Only postponing a real deadline counts as a postponement: changing the guess of an
  // unscheduled/surprise date does not (same rule as TasksService.update).
  const [, postponed, movedEarlier] = await prisma.$transaction([
    // Two phases: the submission is never after the presentation (same rule
    // as update()). Runs first, while the old date is still there.
    prisma.task.updateMany({
      where: { ...scope, submissionDate: { gt: date } },
      data: { submissionDate: date },
    }),
    prisma.task.updateMany({
      where: { ...scope, date: { lt: date }, ...FIRM_DATE_WHERE },
      data: { date, postponedCount: { increment: 1 } },
    }),
    prisma.task.updateMany({
      where: {
        ...scope,
        OR: [{ date: { gte: date } }, { NOT: FIRM_DATE_WHERE }],
      },
      data: { date },
    }),
  ]);
  return { count: postponed.count + movedEarlier.count };
}
