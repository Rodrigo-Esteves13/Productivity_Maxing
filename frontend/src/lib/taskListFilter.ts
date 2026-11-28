import type { Task } from '../types/models';
import { getDateStatus } from '../utils/taskDateStatus';

// Filters of the /tasks page: Area and status. Pure logic, offline.
export const TASK_STATE_FILTERS = ['all', 'pending', 'completed', 'overdue'] as const;
export type TaskStateFilter = (typeof TASK_STATE_FILTERS)[number];
export const ALL_AREAS = 'all';

const STATE_MATCHERS: Record<TaskStateFilter, (task: Task, now: Date) => boolean> = {
  all: () => true,
  pending: (task) => task.progressStatus !== 'COMPLETED',
  completed: (task) => task.progressStatus === 'COMPLETED',
  overdue: (task, now) => getDateStatus(task, now) === 'overdue',
};

export function isTaskStateFilter(value: string): value is TaskStateFilter {
  return (TASK_STATE_FILTERS as readonly string[]).includes(value);
}

/** Filters by Area (id or ALL_AREAS) and status. */
export function filterTasksByAreaAndState(
  tasks: readonly Task[],
  areaId: string,
  state: TaskStateFilter,
  now: Date = new Date(),
): Task[] {
  const matchState = STATE_MATCHERS[state];
  return tasks.filter((task) => (areaId === ALL_AREAS || task.areaId === areaId) && matchState(task, now));
}

/** Searchable text of a task. */
export function taskSearchFields(task: Task): Array<string | null | undefined> {
  return [task.title, task.topics, task.notes, task.area?.name, ...(task.tags ?? [])];
}
