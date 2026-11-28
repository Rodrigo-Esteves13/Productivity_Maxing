import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '../test/hookHarness';
import { bulkDeleteTasks, bulkSetTaskEffort } from '../api/tasksService';
import { TASK_UNDO_MAX } from '../lib/batch';
import { useTaskSelection } from './useTaskSelection';
import type { Task } from '../types/models';

vi.mock('react', async (importOriginal) =>
  (await import('../test/hookHarness')).reactShim(await importOriginal()),
);

const offerUndo = vi.hoisted(() => vi.fn());

vi.mock('../api/tasksService', () => ({
  bulkDeleteTasks: vi.fn().mockResolvedValue({ count: 1 }),
  bulkRescheduleTasks: vi.fn(),
  bulkSetTaskEffort: vi.fn().mockResolvedValue({ count: 1 }),
}));
vi.mock('../api/calendarService', () => ({ syncTaskToCalendar: vi.fn(), unsyncTaskFromCalendar: vi.fn() }));
vi.mock('../lib/restoreTask', () => ({ restoreTasks: vi.fn() }));
vi.mock('../i18n/translate', () => ({ translateNow: (key: string) => key }));
vi.mock('./useCompleteWithUndo', () => ({ useCompleteWithUndo: () => ({ completeMany: vi.fn() }) }));
vi.mock('./useUndoableDelete', () => ({ useUndoableDelete: () => offerUndo }));

const tasks = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ id: `t${i}`, date: '2026-11-01' }) as Task);
const setTasks = vi.fn();

describe('useTaskSelection', () => {
  beforeEach(() => {
    offerUndo.mockClear();
    vi.mocked(bulkDeleteTasks).mockClear();
  });

  it('drops from the selection a task that is no longer visible', async () => {
    let visible = tasks(3);
    const hook = renderHook(() => useTaskSelection(visible, setTasks, 'k'));
    hook.current.toggleSelectMany(['t0', 't1']);
    visible = visible.slice(1);
    hook.rerender();
    expect([...hook.current.selectedIds]).toEqual(['t1']);
    await hook.current.setEffortSelected('LIGHT');
    expect(bulkSetTaskEffort).toHaveBeenCalledWith(['t1'], 'LIGHT');
  });

  it('selects only the given ids and toggles them off', () => {
    const all = tasks(3);
    const hook = renderHook(() => useTaskSelection(all, setTasks, 'k'));
    hook.current.toggleSelectMany(['t0', 't1']);
    expect(hook.current.selectedIds.size).toBe(2);
    hook.current.toggleSelectMany(['t0', 't1']);
    expect(hook.current.selectedIds.size).toBe(0);
  });

  it.each([
    [TASK_UNDO_MAX, 1],
    [TASK_UNDO_MAX + 1, 0],
  ])('offers undo when deleting %i tasks: %i time(s)', async (count, times) => {
    const all = tasks(count);
    const hook = renderHook(() => useTaskSelection(all, setTasks, 'k'));
    hook.current.toggleSelectAll();
    await hook.current.deleteSelected();
    expect(bulkDeleteTasks).toHaveBeenCalledTimes(1);
    expect(offerUndo).toHaveBeenCalledTimes(times);
  });
});
