import { describe, expect, it } from 'vitest';
import { selectableTasksForView } from './taskViewSelection';
import { TASKS_VIEWS } from '../hooks/useTasksView';
import type { Task } from '../types/models';

const task = (id: string, extra: Partial<Task> = {}) =>
  ({
    id,
    date: new Date().toISOString(),
    dateCertainty: 'EXACT',
    progressStatus: 'NOT_STARTED',
    ...extra,
  }) as Task;

const all = [
  task('open'),
  task('done', { progressStatus: 'COMPLETED' }),
  task('blocked', { isBlocked: true }),
  task('undated', { dateCertainty: 'UNKNOWN' as Task['dateCertainty'] }),
];

const idsOn = (view: (typeof TASKS_VIEWS)[number]) =>
  selectableTasksForView(view, all)
    .map((t) => t.id)
    .sort();

describe('selectableTasksForView', () => {
  it.each(['grid', 'board'] as const)('keeps every filtered task in the %s view', (view) => {
    expect(selectableTasksForView(view, all)).toBe(all);
  });

  it('leaves out completed and blocked tasks in the matrix', () => {
    expect(idsOn('matrix')).toEqual(['open', 'undated']);
  });

  it('leaves out completed and undated tasks in the timeline', () => {
    expect(idsOn('timeline')).toEqual(['blocked', 'open']);
  });

  it.each(TASKS_VIEWS)('never adds tasks the filters removed (%s)', (view) => {
    expect(selectableTasksForView(view, [])).toEqual([]);
  });
});
