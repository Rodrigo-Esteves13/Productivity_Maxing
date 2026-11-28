import type { Task } from '../types/models';
import { getDateStatus, type DateStatus } from '../utils/taskDateStatus';
import { formatHandIn, formatTaskDue } from './taskReadiness';

export interface TaskPresentation {
  status: DateStatus;
  isOverdue: boolean;
  // Deadline already formatted in the requested language.
  due: string;
  // Hand-in (two-phase tasks), or null.
  handIn: string | null;
  // Weight in the grade ("20%"), or "N/A".
  weight: string;
}

// What the cards, the board and the table row show for the same task.
export function getTaskPresentation(task: Task, lang?: string, now?: Date): TaskPresentation {
  const status = getDateStatus(task, now);
  return {
    status,
    isOverdue: status === 'overdue',
    due: formatTaskDue(task, lang),
    handIn: formatHandIn(task, lang),
    weight: task.weightPercentage ? `${task.weightPercentage}%` : 'N/A',
  };
}

interface SwipeHandlers {
  onComplete?: (task: Task) => void;
  onReschedule?: (e: React.MouseEvent | null, task: Task) => void;
}

// Card swipe: right completes it (if still open), left
// moves it to tomorrow (only when overdue, like the +1 Day button).
export function getSwipeActions(task: Task, isOverdue: boolean, { onComplete, onReschedule }: SwipeHandlers) {
  return {
    onSwipeRight:
      onComplete && task.progressStatus !== 'COMPLETED' ? () => onComplete(task) : undefined,
    onSwipeLeft: onReschedule && isOverdue ? () => onReschedule(null, task) : undefined,
  };
}
