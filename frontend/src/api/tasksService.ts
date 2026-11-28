// src/api/tasksService.ts
import api from './client';
import { fetchAllPages } from './fetchAllPages';
import { cachedQuery } from './queryCache';
import {
  forgetKnownTasks,
  forgetTasks,
  rememberStatus,
  rememberTasks,
  tasksKey,
  tasksQuery,
} from './catalogCache';
import { notifyDomainChanged } from '../lib/domainEvents';
import type {
  ImportTaskRow,
  ImportTasksResult,
  RestoreTaskInput,
  RestoreTasksResult,
  Task,
  TaskWriteInput,
  WeeklyReview,
} from '../types/models';

// TASK ENDPOINTS
// periodId: omitted = user's active period (backend default); 'all' =
// all periods aggregated ("View all periods" in the selector); a
// UUID = that specific period.
// With per-period cache and stale-while-revalidate (F-16, F-48, see
// catalogCache.ts). `signal` cancels only this caller's wait.
export const getUserTasks = async (periodId?: string, signal?: AbortSignal): Promise<Task[]> => {
  // Follows the cursor pages instead of array mode, which cuts at 1000.
  return cachedQuery(
    tasksKey(periodId),
    (shared) => fetchAllPages<Task>('/tasks', periodId ? { periodId } : {}, shared),
    tasksQuery(periodId),
    { signal },
  );
};

// Writes that correct the tasks "last known" (achievements, F-18)
// instead of throwing it away. The normal cache is invalidated anyway.
const PATCHED = { cacheEffect: 'patched' } as const;

export async function createTask(taskData: TaskWriteInput): Promise<Task> {
  const response = await api.post<Task>('/tasks', taskData, PATCHED);
  // In a period other than the active one: unknown whether it enters the list.
  if (taskData.periodId) forgetKnownTasks();
  else rememberTasks([response.data]);
  // Cards that fetch on their own (Dashboard, Focus) reload.
  notifyDomainChanged('tasks');
  return response.data;
}

export async function getTaskById(id: string): Promise<Task> {
  const response = await api.get<Task>(`/tasks/${id}`);
  return response.data;
}

export async function updateTask(id: string, taskData: TaskWriteInput): Promise<Task> {
  const response = await api.patch<Task>(`/tasks/${id}`, taskData, PATCHED);
  if (taskData.periodId !== undefined) forgetKnownTasks();
  else {
    const { spawnedTasks = [], ...updated } = response.data;
    rememberTasks([updated as Task, ...spawnedTasks]);
  }
  notifyDomainChanged('tasks');
  return response.data;
}

export async function deleteTask(id: string): Promise<void> {
  await api.delete(`/tasks/${id}`, PATCHED);
  forgetTasks([id]);
  notifyDomainChanged('tasks');
}

// Drag-and-drop in TaskGrid: taskIds is the complete sequence as it
// should now appear; the backend converts each one's index into
// sortOrder (see TasksService.reorder).
export async function reorderTasks(taskIds: string[]): Promise<void> {
  await api.patch('/tasks/reorder', { taskIds });
}

// BULK ACTIONS (multi-select on the Dashboard table)
// The backend accepts at most 200 ids per request (@ArrayMaxSize in the bulk
// DTOs). "Select all" on a larger table always failed, so the
// lists go in sequential batches and the counts are summed.
// Mirrors TASK_BULK_MAX (backend/src/tasks/tasks.constants.ts); the
// bulkBatches.test.ts test fails if the two diverge.
export const BULK_TASK_BATCH_SIZE = 200;

export function chunkIds(ids: string[], size = BULK_TASK_BATCH_SIZE): string[][] {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += size) chunks.push(ids.slice(i, i + size));
  return chunks;
}

async function inBatches(
  ids: string[],
  send: (batch: string[]) => Promise<{ count: number }>,
  remember?: (batch: string[]) => void,
): Promise<{ count: number }> {
  let count = 0;
  try {
    for (const batch of chunkIds(ids)) {
      count += (await send(batch)).count;
      remember?.(batch);
    }
  } finally {
    // Even with a failed batch, the previous ones are already saved.
    if (count > 0) notifyDomainChanged('tasks');
  }
  return { count };
}

export async function bulkUpdateTaskStatus(
  ids: string[],
  progressStatus: Task['progressStatus'],
): Promise<{ count: number }> {
  return inBatches(
    ids,
    async (batch) => {
      const response = await api.patch<{ count: number }>(
        '/tasks/bulk-status',
        { ids: batch, progressStatus },
        PATCHED,
      );
      return response.data;
    },
    (batch) => rememberStatus(batch, progressStatus, new Date().toISOString()),
  );
}

export async function bulkSetTaskEffort(
  ids: string[],
  effort: Task['effort'],
): Promise<{ count: number }> {
  return inBatches(ids, async (batch) => {
    const response = await api.patch<{ count: number }>('/tasks/bulk-effort', { ids: batch, effort });
    return response.data;
  });
}

// "Move to" of the selection: date in ISO (UTC midnight of the chosen day).
// Already completed tasks stay where they are (see bulk-reschedule.util.ts).
export async function bulkRescheduleTasks(ids: string[], date: string): Promise<{ count: number }> {
  return inBatches(ids, async (batch) => {
    const response = await api.patch<{ count: number }>('/tasks/bulk-reschedule', { ids: batch, date });
    return response.data;
  });
}

export async function bulkDeleteTasks(ids: string[]): Promise<{ count: number }> {
  return inBatches(
    ids,
    async (batch) => {
      const response = await api.post<{ count: number }>('/tasks/bulk-delete', { ids: batch }, PATCHED);
      return response.data;
    },
    forgetTasks,
  );
}

// "Undo" of bulk delete: one batch per request (see lib/restoreTask.ts).
export async function restoreTasksBatch(tasks: RestoreTaskInput[]): Promise<RestoreTasksResult> {
  const response = await api.post<RestoreTasksResult>('/tasks/bulk-restore', { tasks });
  notifyDomainChanged('tasks');
  return response.data;
}

// Excel/CSV import - see hooks/useTaskImport.ts, which parses the file
// with SheetJS and maps its Area/Type NAME columns to the IDs/keys this
// endpoint expects before calling it.
export async function importTasks(rows: ImportTaskRow[]): Promise<ImportTasksResult> {
  const response = await api.post<ImportTasksResult>('/tasks/import', { tasks: rows });
  notifyDomainChanged('tasks');
  return response.data;
}

// OVERDUE CHECK-IN
// Overdue tasks, not yet marked as COMPLETED, that have not been
// asked about today: feeds the OverdueCheckinModal.
export const getOverdueCheckins = async (): Promise<Task[]> => {
  const response = await api.get<Task[]>('/tasks/overdue-checkins');
  return response.data;
};

// Records the user's answer to "is this task already done?" for an overdue
// task. isCompleted=true really marks it as COMPLETED;
// isCompleted=false only avoids repeating the question today (or during
// `snoozeDays`). `realGrade` only counts when isCompleted=true.
export interface OverdueAnswer {
  isCompleted: boolean;
  realGrade?: number;
  snoozeDays?: number;
}

export const confirmOverdueTask = async (
  id: string,
  answer: OverdueAnswer,
): Promise<Task> => {
  const response = await api.patch<Task>(`/tasks/${id}/overdue-checkin`, answer, PATCHED);
  rememberTasks([response.data]);
  notifyDomainChanged('tasks');
  return response.data;
};

export const getWeeklyReview = async (): Promise<WeeklyReview> => {
  const response = await api.get<WeeklyReview>('/tasks/weekly-review');
  return response.data;
};
