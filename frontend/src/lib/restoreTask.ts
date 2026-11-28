import { createTask, restoreTasksBatch } from '../api/tasksService';
import { addSubtasksBulk } from '../api/subtasksService';
import type { RestoreTaskInput, Task, TaskWriteInput } from '../types/models';

// Mirrors TASK_RESTORE_BATCH_MAX (backend/src/tasks/tasks.constants.ts); the
// restoreTask.test.ts test fails if the two diverge.
export const RESTORE_BATCH_SIZE = 25;
// Margin below the default backend body limit (100 KB).
export const RESTORE_BATCH_MAX_BYTES = 90_000;

// Data to recreate a deleted task (the id changes). Keeps the state
// (progress, actual grade, pinned) and the repetition; history, attachments, link to
// another task and Calendar event do not come back.
function restoreInput(task: Task): TaskWriteInput & { tags?: string[] } {
  return {
    title: task.title,
    areaId: task.areaId,
    periodId: task.periodId ?? undefined,
    date: task.date,
    type: task.type,
    academicType: task.academicType,
    topics: task.topics,
    notes: task.notes,
    tags: task.tags,
    referenceLink: task.referenceLink,
    isPinned: task.isPinned,
    difficulty: task.difficulty,
    effort: task.effort ?? null,
    dateCertainty: task.dateCertainty,
    isBlocked: task.isBlocked,
    availableFrom: task.availableFrom ?? null,
    submissionDate: task.submissionDate ?? null,
    onTime: task.onTime ?? null,
    submissionOnTime: task.submissionOnTime ?? null,
    priority: task.priority ?? undefined,
    progressStatus: task.progressStatus,
    weightPercentage: task.weightPercentage,
    estimatedMinutes: task.estimatedMinutes ?? null,
    recalledStudyMinutes: task.recalledStudyMinutes ?? null,
    targetGrade: task.targetGrade ?? null,
    realGrade: task.realGrade ?? null,
    calendarDurationMinutes: task.calendarDurationMinutes ?? null,
    recurrenceFrequency: task.recurrenceFrequency ?? null,
    recurrenceInterval: task.recurrenceInterval,
    recurrenceUntil: task.recurrenceUntil ?? null,
  };
}

// "Undo" after deleting a task.
export async function restoreTask(task: Task): Promise<Task> {
  const created = await createTask(restoreInput(task));
  const titles = (task.subtasks ?? []).map((s) => s.title);
  if (titles.length === 0) return created;
  try {
    return { ...created, subtasks: await addSubtasksBulk(created.id, titles) };
  } catch {
    return created;
  }
}

// Batches limited in count and size; a huge task goes alone.
export function restoreBatches(items: RestoreTaskInput[]): RestoreTaskInput[][] {
  const encoder = new TextEncoder();
  const batches: RestoreTaskInput[][] = [];
  let bytes = 0;
  for (const item of items) {
    const size = encoder.encode(JSON.stringify(item)).length;
    const current = batches[batches.length - 1];
    if (!current || current.length >= RESTORE_BATCH_SIZE || bytes + size > RESTORE_BATCH_MAX_BYTES) {
      batches.push([item]);
      bytes = size;
    } else {
      current.push(item);
      bytes += size;
    }
  }
  return batches;
}

// "Undo" after bulk deletion. A failed batch does not stop the following ones.
export async function restoreTasks(tasks: Task[]): Promise<{ restored: Task[]; failed: number }> {
  const items: RestoreTaskInput[] = tasks.map((task) => ({
    ...restoreInput(task),
    completedAt: task.completedAt,
    subtasks: (task.subtasks ?? []).map(({ title, isDone }) => ({ title, isDone })),
  }));
  const restored: Task[] = [];
  let failed = 0;
  for (const batch of restoreBatches(items)) {
    try {
      const result = await restoreTasksBatch(batch);
      restored.push(...result.restored.map((entry) => entry.task));
      failed += result.failed.length;
    } catch {
      failed += batch.length;
    }
  }
  return { restored, failed };
}
