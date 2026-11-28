import { describe, expect, it } from 'vitest';
import { isSortableColumn, sortTasks } from './taskSorting';
import type { Task } from '../types/models';

// Only the fields the sorting reads; the rest of Task does not matter here.
function makeTask(overrides: Partial<Task> & { id: string }): Task {
  return {
    title: overrides.id,
    date: '2026-10-10T00:00:00.000Z',
    difficulty: 'MEDIUM',
    progressStatus: 'ON_TRACK',
    priorityOrder: null,
    realGrade: null,
    academicType: null,
    area: { name: 'A' },
    ...overrides,
  } as unknown as Task;
}

const ids = (tasks: Task[]) => tasks.map((t) => t.id);

describe('sortTasks', () => {
  it('sorts by date ascending and descending', () => {
    const tasks = [
      makeTask({ id: 'b', date: '2026-10-12T00:00:00.000Z' }),
      makeTask({ id: 'a', date: '2026-10-10T00:00:00.000Z' }),
      makeTask({ id: 'c', date: '2026-10-11T00:00:00.000Z' }),
    ];
    expect(ids(sortTasks(tasks, 'date', 'asc'))).toEqual(['a', 'c', 'b']);
    expect(ids(sortTasks(tasks, 'date', 'desc'))).toEqual(['b', 'c', 'a']);
  });

  it('Date TBD and Surprise go last in both directions', () => {
    const tasks = [
      makeTask({ id: 'tbd', date: '2026-10-11T00:00:00.000Z', dateCertainty: 'UNKNOWN' }),
      makeTask({ id: 'late', date: '2026-10-20T00:00:00.000Z' }),
      makeTask({ id: 'surprise', date: '2026-10-01T00:00:00.000Z', dateCertainty: 'SURPRISE' }),
      makeTask({ id: 'early', date: '2026-10-05T00:00:00.000Z', dateCertainty: 'APPROXIMATE' }),
    ];
    expect(ids(sortTasks(tasks, 'date', 'asc'))).toEqual(['early', 'late', 'tbd', 'surprise']);
    expect(ids(sortTasks(tasks, 'date', 'desc'))).toEqual(['late', 'early', 'tbd', 'surprise']);
  });

  it('priority: lowest priorityOrder first in asc', () => {
    const tasks = [
      makeTask({ id: 'low', priorityOrder: 3 }),
      makeTask({ id: 'high', priorityOrder: 1 }),
      makeTask({ id: 'mid', priorityOrder: 2 }),
    ];
    expect(ids(sortTasks(tasks, 'priority', 'asc'))).toEqual(['high', 'mid', 'low']);
    expect(ids(sortTasks(tasks, 'priority', 'desc'))).toEqual(['low', 'mid', 'high']);
  });

  it('tasks without priority always go last, in any direction', () => {
    const tasks = [
      makeTask({ id: 'none', priorityOrder: null }),
      makeTask({ id: 'high', priorityOrder: 1 }),
      makeTask({ id: 'low', priorityOrder: 3 }),
    ];
    expect(ids(sortTasks(tasks, 'priority', 'asc')).at(-1)).toBe('none');
    expect(ids(sortTasks(tasks, 'priority', 'desc')).at(-1)).toBe('none');
  });

  it('difficulty uses the natural order, not alphabetical', () => {
    const tasks = [
      makeTask({ id: 'vh', difficulty: 'VERY_HARD' }),
      makeTask({ id: 've', difficulty: 'VERY_EASY' }),
      makeTask({ id: 'm', difficulty: 'MEDIUM' }),
    ];
    expect(ids(sortTasks(tasks, 'difficulty', 'asc'))).toEqual(['ve', 'm', 'vh']);
  });

  it('title ignores case and sorts numbers naturally', () => {
    const tasks = [
      makeTask({ id: '1', title: 'Frequência 10' }),
      makeTask({ id: '2', title: 'frequência 2' }),
      makeTask({ id: '3', title: 'Frequência 1' }),
    ];
    expect(ids(sortTasks(tasks, 'title', 'asc'))).toEqual(['3', '2', '1']);
  });

  it('actual grade: without a grade goes last', () => {
    const tasks = [
      makeTask({ id: 'n', realGrade: null }),
      makeTask({ id: '14', realGrade: 14 }),
      makeTask({ id: '18', realGrade: 18 }),
    ];
    expect(ids(sortTasks(tasks, 'grade', 'desc'))).toEqual(['18', '14', 'n']);
  });

  it('is stable on ties and does not change the original array', () => {
    const tasks = [
      makeTask({ id: 'x', priorityOrder: 1 }),
      makeTask({ id: 'y', priorityOrder: 1 }),
      makeTask({ id: 'z', priorityOrder: 1 }),
    ];
    const copy = [...tasks];
    expect(ids(sortTasks(tasks, 'priority', 'desc'))).toEqual(['x', 'y', 'z']);
    expect(tasks).toEqual(copy);
  });
});

describe('isSortableColumn', () => {
  it('the calendar column is not sortable', () => {
    expect(isSortableColumn('calendar')).toBe(false);
    expect(isSortableColumn('date')).toBe(true);
    expect(isSortableColumn('priority')).toBe(true);
  });
});
