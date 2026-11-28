import { beforeEach, describe, expect, it, vi } from 'vitest';
import backendConstants from '../../../backend/src/tasks/tasks.constants.ts?raw';
import { restoreTasksBatch } from '../api/tasksService';
import { TASK_UNDO_MAX } from './batch';
import { RESTORE_BATCH_MAX_BYTES, RESTORE_BATCH_SIZE, restoreBatches, restoreTasks } from './restoreTask';
import type { RestoreTaskInput, Task } from '../types/models';

vi.mock('../api/tasksService', () => ({ createTask: vi.fn(), restoreTasksBatch: vi.fn() }));
vi.mock('../api/subtasksService', () => ({ addSubtasksBulk: vi.fn() }));

const task = (id: number, extra: Partial<Task> = {}) =>
  ({ id: `t${id}`, title: `T${id}`, areaId: 'a', completedAt: null, ...extra }) as Task;
const many = (count: number) => Array.from({ length: count }, (_, i) => task(i));

describe('restoreTasks', () => {
  beforeEach(() => vi.mocked(restoreTasksBatch).mockReset());

  it('mirrors the backend limits', () => {
    expect(backendConstants).toContain(`TASK_RESTORE_BATCH_MAX = ${RESTORE_BATCH_SIZE};`);
    expect(backendConstants).toContain(`TASK_BULK_MAX = ${TASK_UNDO_MAX};`);
  });

  it('splits by count and by body size', () => {
    expect(restoreBatches(many(60) as unknown as RestoreTaskInput[]).map((b) => b.length)).toEqual([25, 25, 10]);
    const big = { title: 'x'.repeat(RESTORE_BATCH_MAX_BYTES / 2 + 1) };
    expect(restoreBatches([big, big, big]).map((b) => b.length)).toEqual([1, 1, 1]);
    expect(restoreBatches([])).toEqual([]);
  });

  it('keeps recurrence, completion date and checklist state', async () => {
    vi.mocked(restoreTasksBatch).mockResolvedValue({ restored: [], failed: [] });
    await restoreTasks([
      task(1, {
        completedAt: '2026-11-01T10:00:00Z',
        recurrenceFrequency: 'WEEKLY',
        subtasks: [{ title: 's', isDone: true } as NonNullable<Task['subtasks']>[number]],
      }),
    ]);
    expect(vi.mocked(restoreTasksBatch).mock.calls[0][0][0]).toMatchObject({
      completedAt: '2026-11-01T10:00:00Z',
      recurrenceFrequency: 'WEEKLY',
      subtasks: [{ title: 's', isDone: true }],
    });
  });

  it('keeps going after a failed batch and counts the failures', async () => {
    vi.mocked(restoreTasksBatch)
      .mockRejectedValueOnce(new Error('429'))
      .mockResolvedValueOnce({ restored: [{ index: 0, task: task(99) }], failed: [1] });
    const result = await restoreTasks(many(27));
    expect(result.failed).toBe(26);
    expect(result.restored.map((t) => t.id)).toEqual(['t99']);
  });
});
