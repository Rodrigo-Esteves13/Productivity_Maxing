import type { Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { LONG_TRANSACTION_TIMEOUT_MS } from '../common/time.constants';

// Timeout of the transactions that hold a user's task write lock.
// Includes the import (a whole sheet in a single INSERT), hence the long value.
export const TASK_WRITE_TRANSACTION_TIMEOUT_MS = LONG_TRANSACTION_TIMEOUT_MS;

/**
 * Per-user lock until the end of the transaction (B-42). Serializes the task
 * writes of the same user: validating the weight (100% limit per course) and
 * computing the next sortOrder become atomic with the insert.
 *
 * $executeRaw and not $queryRaw: pg_advisory_xact_lock returns void and
 * Prisma's $queryRaw cannot read void columns. Tagged template: the userId
 * always goes as a parameter, never concatenated into the SQL.
 *
 * The lock is reentrant within the same transaction, so requesting it again
 * inside a transaction that already holds it does not block.
 */
export async function lockUserTaskWrites(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}))`;
}

/**
 * Runs `work` with the user's task write lock. With `tx` (nested call,
 * already inside a transaction of the caller) it reuses it instead of
 * opening another one: never a transaction inside a transaction, nor a
 * deadlock against its own connection.
 */
export async function runWithUserTaskLock<T>(
  prisma: PrismaService,
  userId: string,
  work: (tx: Prisma.TransactionClient) => Promise<T>,
  tx?: Prisma.TransactionClient,
): Promise<T> {
  if (tx) {
    await lockUserTaskWrites(tx, userId);
    return work(tx);
  }
  return prisma.$transaction(
    async (inner) => {
      await lockUserTaskWrites(inner, userId);
      return work(inner);
    },
    { timeout: TASK_WRITE_TRANSACTION_TIMEOUT_MS },
  );
}

/** Next sortOrder of the user's manual order (end of the list, never 0). */
export async function nextTaskSortOrder(
  db: Prisma.TransactionClient,
  userId: string,
): Promise<number> {
  const max = await db.task.aggregate({
    where: { userId },
    _max: { sortOrder: true },
  });
  return (max._max.sortOrder ?? 0) + 1;
}
