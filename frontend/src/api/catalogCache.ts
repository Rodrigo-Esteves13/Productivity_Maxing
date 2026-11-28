import { notifyDomainChanged } from '../lib/domainEvents';
import {
  forgetLastKnown,
  patchLastKnown,
  peekLastKnown,
  subscribeToRevalidated,
  type QueryOptions,
} from './queryCache';
import type { Area, Task, TaskMeta } from '../types/models';

// Cache policy of the lists requested everywhere (F-16): tasks by
// period, areas and the metadata catalog. Any non-neutral write
// clears everything (mutationInvalidation.ts), so the TTL only covers changes made
// outside this tab and outside another tab of the same browser (agent, classGroup, admin).

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;

// Tasks: change a lot. Fresh for 10 s, then shows the copy and revalidates up to 1 min.
export const TASKS_FRESH_MS = 10 * SECOND_MS;
export const TASKS_STALE_MS = MINUTE_MS;
// Areas: rarely change (admin, proposals). Fresh for 1 min, revalidates up to 10 min.
export const AREAS_FRESH_MS = MINUTE_MS;
export const AREAS_STALE_MS = 10 * MINUTE_MS;
// Metadata (types, priorities, statuses): admin catalog, almost static.
export const META_FRESH_MS = 5 * MINUTE_MS;
export const META_STALE_MS = 30 * MINUTE_MS;
// Maximum age of the tasks "last known" for counting achievements.
export const KNOWN_TASKS_MAX_AGE_MS = 10 * MINUTE_MS;

const COMPLETED: Task['progressStatus'] = 'COMPLETED';

// Shallow copy per item: protects the array and the top-level fields. Callers
// do not mutate nested arrays (subtasks, tags), they only replace them.
export const cloneTasks = (tasks: Task[]): Task[] => tasks.map((task) => ({ ...task }));
const cloneAreas = (areas: Area[]): Area[] => areas.map((area) => ({ ...area }));
const cloneMeta = (meta: TaskMeta): TaskMeta => structuredClone(meta);

const DEFAULT_PERIOD = '';

export const tasksKey = (periodId?: string): string => `tasks|${periodId ?? DEFAULT_PERIOD}`;
// List of the server's active period (no periodId): the one achievements use.
export const DEFAULT_TASKS_KEY = tasksKey();
export const areasKey = (periodId: string | undefined, includeHidden: boolean): string =>
  `areas|${periodId ?? ''}|${includeHidden ? 'hidden' : 'visible'}`;
export const META_KEY = 'tasks-meta';

export function tasksQuery(periodId?: string): QueryOptions<Task[]> {
  return {
    freshMs: TASKS_FRESH_MS,
    staleMs: TASKS_STALE_MS,
    clone: cloneTasks,
    keepLastKnown: periodId === undefined,
    // Another person/device changed the tasks: the cards reload.
    onRevalidated: () => notifyDomainChanged('tasks'),
  };
}

export const AREAS_QUERY: QueryOptions<Area[]> = {
  freshMs: AREAS_FRESH_MS,
  staleMs: AREAS_STALE_MS,
  clone: cloneAreas,
};

export const META_QUERY: QueryOptions<TaskMeta> = {
  freshMs: META_FRESH_MS,
  staleMs: META_STALE_MS,
  clone: cloneMeta,
};

// New list of a period whose old copy was served (background revalidation).
export function subscribeToRevalidatedTasks(
  periodId: string | undefined,
  listener: (tasks: Task[]) => void,
): () => void {
  return subscribeToRevalidated<Task[]>(tasksKey(periodId), listener);
}

// "Last known" tasks of the active period, corrected by the writes
// the service itself knows how to apply (F-18). undefined = go to the network.
export function peekKnownTasks(): Task[] | undefined {
  return peekLastKnown<Task[]>(DEFAULT_TASKS_KEY, KNOWN_TASKS_MAX_AGE_MS, cloneTasks);
}

// Replaces (or merges) tasks returned by the backend.
export function rememberTasks(tasks: Task[]): void {
  if (tasks.length === 0) return;
  const byId = new Map(tasks.map((task) => [task.id, task]));
  patchLastKnown<Task[]>(DEFAULT_TASKS_KEY, (list) => {
    const known = new Set(list.map((task) => task.id));
    return [
      ...list.map((task) => byId.get(task.id) ?? task),
      ...tasks.filter((task) => !known.has(task.id)),
    ];
  });
}

export function forgetTasks(ids: readonly string[]): void {
  const gone = new Set(ids);
  patchLastKnown<Task[]>(DEFAULT_TASKS_KEY, (list) => list.filter((task) => !gone.has(task.id)));
}

// Same effect as the backend in bulk-status: completedAt now on completion,
// cleared when leaving COMPLETED.
export function rememberStatus(ids: readonly string[], status: Task['progressStatus'], at: string): void {
  const changed = new Set(ids);
  patchLastKnown<Task[]>(DEFAULT_TASKS_KEY, (list) =>
    list.map((task) => {
      if (!changed.has(task.id) || task.progressStatus === status) return task;
      return { ...task, progressStatus: status, completedAt: status === COMPLETED ? at : null };
    }),
  );
}

// Write that may remove or add tasks in the active period without us knowing.
export function forgetKnownTasks(): void {
  forgetLastKnown(DEFAULT_TASKS_KEY);
}
