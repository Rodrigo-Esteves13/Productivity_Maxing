import type { Difficulty, ProgressStatus, Task } from '../types/models';
import type { TasksTableColumnId } from '../lib/tasksTableColumns';
import type { SortDirection } from '../lib/sortDirection';
import { hasFirmDate } from '../lib/taskReadiness';

// "Natural" (ascending) order of each enum: lower = lighter / earlier.
const DIFFICULTY_RANK: Record<Difficulty, number> = {
  VERY_EASY: 0,
  EASY: 1,
  MEDIUM: 2,
  HARD: 3,
  VERY_HARD: 4,
};

const PROGRESS_RANK: Record<ProgressStatus, number> = {
  VERY_BEHIND: 0,
  BEHIND: 1,
  ON_TRACK: 2,
  AHEAD: 3,
  NOT_STARTED: 4,
  COMPLETED: 5,
};

// Keys the user can choose to sort by (dashboard columns
// and modes of the tasks page).
export type TaskSortKey = TasksTableColumnId;

// Columns without a meaningful order (the calendar button).
const UNSORTABLE: ReadonlySet<TasksTableColumnId> = new Set<TasksTableColumnId>(['calendar']);

export function isSortableColumn(id: TasksTableColumnId): boolean {
  return !UNSORTABLE.has(id);
}

// Compares two values that may be missing. Missing values ALWAYS go
// last, whatever the direction (a task without priority must never
// appear at the top just because the order was reversed).
function compareNullable(a: number | null, b: number | null, direction: SortDirection): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return direction === 'asc' ? a - b : b - a;
}

function dueTime(task: Task): number | null {
  return hasFirmDate(task) ? new Date(task.date).getTime() : null;
}

function compareText(a: string, b: string, direction: SortDirection): number {
  const result = a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });
  return direction === 'asc' ? result : -result;
}

function compareByKey(a: Task, b: Task, key: TaskSortKey, direction: SortDirection): number {
  switch (key) {
    case 'date':
      // "Date TBD" and "Surprise" only store a guess for the plan: without
      // this they ended up in the middle of the real dates. They go last, like the
      // other columns without a value.
      return compareNullable(dueTime(a), dueTime(b), direction);
    case 'area':
      return compareText(a.area?.name ?? '', b.area?.name ?? '', direction);
    case 'title':
      return compareText(a.title, b.title, direction);
    case 'type':
      return compareText(a.academicType ?? '', b.academicType ?? '', direction);
    case 'difficulty':
      return compareNullable(DIFFICULTY_RANK[a.difficulty], DIFFICULTY_RANK[b.difficulty], direction);
    case 'priority':
      // priorityOrder: lower = higher priority (/task-types convention).
      // 'asc' = highest priority first.
      return compareNullable(a.priorityOrder, b.priorityOrder, direction);
    case 'status':
      return compareNullable(PROGRESS_RANK[a.progressStatus], PROGRESS_RANK[b.progressStatus], direction);
    case 'grade':
      return compareNullable(a.realGrade ?? null, b.realGrade ?? null, direction);
    case 'calendar':
      return 0;
  }
}

// Stable sort (Array.prototype.sort is stable): ties keep the
// order they already had. Does not change the received array.
export function sortTasks(
  tasks: readonly Task[],
  key: TaskSortKey,
  direction: SortDirection,
): Task[] {
  return [...tasks].sort((a, b) => compareByKey(a, b, key, direction));
}
