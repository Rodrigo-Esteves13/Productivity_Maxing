// Bulk actions done with the single record endpoints.

// Simultaneous requests in each batch.
export const BATCH_CONCURRENCY = 5;
// Records per action with one request each: stays below the backend per minute
// limits (60 flashcard writes, 100 per route for the rest).
export const BULK_ACTION_MAX = 50;
// Bulk deleted tasks that still have "Undo": the backend TASK_BULK_MAX
// (the restore goes in batches through POST /tasks/bulk-restore).
export const TASK_UNDO_MAX = 200;

export interface BatchOutcome<T, R> {
  done: { item: T; value: R }[];
  failed: T[];
}

// Runs `run` for each item, `size` at a time. One failure does not stop the rest.
export async function settleInBatches<T, R>(
  items: readonly T[],
  run: (item: T) => Promise<R>,
  size: number = BATCH_CONCURRENCY,
): Promise<BatchOutcome<T, R>> {
  const outcome: BatchOutcome<T, R> = { done: [], failed: [] };
  for (let start = 0; start < items.length; start += size) {
    const batch = items.slice(start, start + size);
    const results = await Promise.allSettled(batch.map((item) => run(item)));
    results.forEach((result, index) => {
      if (result.status === 'fulfilled') outcome.done.push({ item: batch[index], value: result.value });
      else outcome.failed.push(batch[index]);
    });
  }
  return outcome;
}
