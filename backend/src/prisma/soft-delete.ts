import { Prisma } from '@prisma/client';

/**
 * Soft delete for Task and NotebookEntry: a "delete" only sets `deletedAt`, so
 * "Undo" brings the row back with everything attached to it. This extension
 * hides those rows from every top-level read and update of the two models.
 *
 * NOT covered (filter by hand with NOT_DELETED):
 * - relation reads, filters and _count from another model (`task`, `tasks`,
 *   `notebookEntry` ...);
 * - raw SQL.
 *
 * A query that names `deletedAt` in its `where` is left alone (restore, purge,
 * data export). delete / deleteMany are real deletes and are never touched.
 */
export const SOFT_DELETE_MODELS: ReadonlySet<string> = new Set([
  'Task',
  'NotebookEntry',
]);

export const FILTERED_OPERATIONS: ReadonlySet<string> = new Set([
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
  'update',
  'updateMany',
  'updateManyAndReturn',
]);

/** Filter for relation reads: `where: { ...NOT_DELETED }`. */
export const NOT_DELETED = { deletedAt: null } as const;

type QueryArgs = { where?: Record<string, unknown> } & Record<string, unknown>;

export function withSoftDeleteFilter(
  model: string,
  operation: string,
  args: unknown,
): unknown {
  if (!SOFT_DELETE_MODELS.has(model) || !FILTERED_OPERATIONS.has(operation)) {
    return args;
  }
  const query = (args ?? {}) as QueryArgs;
  if (query.where && 'deletedAt' in query.where) return args;
  return { ...query, where: { ...query.where, ...NOT_DELETED } };
}

export const softDeleteExtension = Prisma.defineExtension({
  name: 'soft-delete',
  query: {
    $allModels: {
      $allOperations({ model, operation, args, query }) {
        return query(
          withSoftDeleteFilter(model, operation, args) as typeof args,
        );
      },
    },
  },
});
