import type { Task } from '../types/models';
import type { TasksView } from '../hooks/useTasksView';
import { groupByQuadrant, QUADRANTS } from './eisenhower';
import { buildTimeline } from './taskTimeline';

const TASKS_ON_VIEW: Record<TasksView, (tasks: Task[]) => Task[]> = {
  grid: (tasks) => tasks,
  board: (tasks) => tasks,
  matrix: (tasks) => {
    const groups = groupByQuadrant(tasks);
    return QUADRANTS.flatMap((quadrant) => groups[quadrant]);
  },
  timeline: (tasks) => buildTimeline(tasks).rows.map((row) => row.task),
};

// The filtered tasks a view can actually show. The selection is limited to
// them: a task the view hides (e.g. completed in the matrix) stops counting.
export function selectableTasksForView(view: TasksView, tasks: Task[]): Task[] {
  return TASKS_ON_VIEW[view](tasks);
}
