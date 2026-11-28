import type { Task } from '../types/models';
import type { DashboardWidgetKey } from '../hooks/useDashboardWidgetPrefs';
import { hasFirmDate } from './taskReadiness';

// Dashboard "exam week" mode: only tests and exams in the table, the
// countdown at the top and the rest of the cards hidden.

const COMPLETED_STATUS: Task['progressStatus'] = 'COMPLETED';

// Card that stays visible in exam mode (if the person did not hide it):
// today still matters in the middle of exams.
// The gap between tests is what matters most in exam season.
const KEPT_IN_EXAM_MODE: DashboardWidgetKey[] = ['today', 'testGaps'];

/** Test or exam: the academic type is a fixed date event (same signal as Schedule). */
export function isExamTask(task: Task): boolean {
  return task.academicTypeIsEvent === true;
}

/** Pending tests and exams from today onwards, from closest to farthest. */
export function upcomingExams(tasks: Task[], todayKey: string): Task[] {
  return tasks
    .filter((task) => isExamTask(task) && task.progressStatus !== COMPLETED_STATUS)
    .filter((task) => hasFirmDate(task) && task.date.slice(0, 10) >= todayKey)
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** Card visibility in exam mode: everything hidden except KEPT_IN_EXAM_MODE. */
export function examModeVisibility(
  visibility: Record<DashboardWidgetKey, boolean>,
): Record<DashboardWidgetKey, boolean> {
  const result = { ...visibility };
  for (const key of Object.keys(result) as DashboardWidgetKey[]) {
    result[key] = KEPT_IN_EXAM_MODE.includes(key) && visibility[key];
  }
  return result;
}
