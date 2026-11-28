import type { Task } from '../types/models';
import { effectiveDeadlineMs, wasCompletedOnTime } from '../utils/deadlineCompliance';
import { hasFirmDate } from './taskReadiness';
import * as bus from './bus';

// "Did you finish on time?" when completing a task after the deadline: whoever
// presents on the day and only marks it done later should not show as late.
// In a two phase work it asks about the submission and the presentation.

export type OnTimePhase = 'submission' | 'main';

/** The phases whose deadline has already passed at this moment (the only doubtful ones). */
export function onTimeQuestions(
  task: Pick<Task, 'date' | 'dateCertainty' | 'submissionDate' | 'academicTypeIsEvent'>,
  now: Date = new Date(),
): OnTimePhase[] {
  // Unscheduled or surprise date: there is no deadline to miss.
  if (!hasFirmDate(task)) return [];
  const phases: OnTimePhase[] = [];
  if (task.submissionDate && now.getTime() > effectiveDeadlineMs({ date: task.submissionDate })) {
    phases.push('submission');
  }
  // Tests and exams (events) are never "submitted" late.
  if (!task.academicTypeIsEvent && now.getTime() > effectiveDeadlineMs(task)) phases.push('main');
  return phases;
}

/** Called after completing tasks: opens the question for those that need it. */
export function askIfFinishedOnTime(tasks: Task[]): void {
  const pending = tasks.filter((task) => onTimeQuestions(task).length > 0);
  if (pending.length > 0) bus.emit('tasks:askOnTime', pending);
}

/**
 * An already completed task where the answer changes something: it was late
 * by the calculation, or already has an answer (so it can be changed). Those
 * completed on time and without an answer need no question.
 */
export function canReviewOnTime(task: Task, now: Date = new Date()): boolean {
  if (task.progressStatus !== 'COMPLETED' || onTimeQuestions(task, now).length === 0) return false;
  const answered = task.onTime != null || task.submissionOnTime != null;
  return answered || wasCompletedOnTime(task) === false;
}
