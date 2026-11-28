import type { Task } from '../types/models';
import { hasFirmDate } from './taskReadiness';

// Applies locally what PATCH /tasks/bulk-reschedule saves (same rule as
// backend/src/tasks/bulk-reschedule.util.ts), so the list is not requested again:
// completed ones do not change, only pushing back a real deadline counts as a postponement and the
// hand-in never ends up after the new date. `date` in ISO.
export function applyBulkReschedule(tasks: Task[], ids: ReadonlySet<string>, date: string): Task[] {
  const target = new Date(date).getTime();
  return tasks.map((task) => {
    if (!ids.has(task.id) || task.progressStatus === 'COMPLETED') return task;
    const postponed = hasFirmDate(task) && new Date(task.date).getTime() < target;
    const handInAfter = !!task.submissionDate && new Date(task.submissionDate).getTime() > target;
    return {
      ...task,
      date,
      postponedCount: task.postponedCount + (postponed ? 1 : 0),
      ...(handInAfter ? { submissionDate: date } : {}),
    };
  });
}
