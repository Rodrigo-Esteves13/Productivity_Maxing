import { createTask, restoreTasksBatch } from '../api/tasksService';
import { addSubtasksBulk } from '../api/subtasksService';
import type { RestoreTaskInput, Task, TaskWriteInput } from '../types/models';

// Espelha TASK_RESTORE_BATCH_MAX (backend/src/tasks/tasks.constants.ts); o
// teste restoreTask.test.ts falha se os dois divergirem.
export const RESTORE_BATCH_SIZE = 25;
// Folga abaixo do limite de corpo por defeito do backend (100 KB).
export const RESTORE_BATCH_MAX_BYTES = 90_000;

// Dados para recriar uma tarefa apagada (o id muda). Mantem o estado
// (progresso, nota real, fixada) e a repeticao; historico, anexos, ligacao a
// outra tarefa e evento do Calendar nao voltam.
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

// "Anular" depois de apagar uma tarefa.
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

// Lotes limitados em numero e em tamanho; uma tarefa enorme vai sozinha.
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

// "Anular" depois de apagar em massa. Um lote falhado nao para os seguintes.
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
