import type { Task } from '../types/models';

export interface BlockerOption {
  id: string;
  title: string;
}

/** Tasks that can be chosen as blocker: open ones, excluding the task itself. */
export function openBlockerOptions(tasks: readonly Task[], excludeId?: string): BlockerOption[] {
  return tasks
    .filter((task) => task.id !== excludeId && task.progressStatus !== 'COMPLETED')
    .map((task) => ({ id: task.id, title: task.title }))
    .sort((a, b) => a.title.localeCompare(b.title));
}
