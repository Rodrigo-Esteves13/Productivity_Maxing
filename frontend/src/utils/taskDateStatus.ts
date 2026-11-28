import type { Task } from '../types/models';
import { MS_PER_HOUR, MS_PER_DAY } from '../lib/timeConstants';
import { isUtcMidnight, taskDayKey, todayKey as localTodayKey } from '../lib/dateKey';
import { translateNow } from '../i18n/translate';
import { hasFirmDate } from '../lib/taskReadiness';

export type DateStatus = 'completed' | 'overdue' | 'today' | 'upcoming';

// Classifies the task by date + progressStatus:
// - already completed (COMPLETED) always wins that classification, even if
//   the reference date has already passed or is still upcoming;
// - otherwise, compares the task's `date` to today.
export function getDateStatus(task: Task, now: Date = new Date()): DateStatus {
  if (task.progressStatus === 'COMPLETED') return 'completed';
  // Date not set or surprise: the date is only a guess, never overdue
  // nor "today" (same rule as ACTIONABLE_DEADLINE_WHERE in the backend).
  if (!hasFirmDate(task)) return 'upcoming';

  // "Today" is the person's local day (rule in lib/dateKey.ts). A task without a
  // time counts by the stored day (UTC midnight), one with a time by the local day
  // of the instant. Comparing in UTC put "today" on the wrong day between 00:00 and
  // 01:00 in Lisbon in summer and every night west of UTC (F-09).
  const todayKey = localTodayKey(now);
  const taskKey = taskDayKey(new Date(task.date));

  if (taskKey === todayKey) return 'today';
  return taskKey < todayKey ? 'overdue' : 'upcoming';
}


// Real deadline of a task. Tasks without a time (the form only has a date) are
// stored at UTC midnight of that day, and the deadline is the END of that day. Counting
// up to midnight itself showed "1h left" at 11pm on the eve of a test and
// "overdue" during the day itself, unlike getDateStatus ("today").
export function getDeadlineMs(task: Pick<Task, 'date'>): number {
  const date = new Date(task.date);
  return isUtcMidnight(date) ? date.getTime() + MS_PER_DAY : date.getTime();
}

// Short text for the time remaining (or already elapsed) until the due
// date, to complement DateStatusBadge (which only says "Overdue"/"Upcoming",
// without quantifying how much). Completed tasks don't show a count -
// "how much is left" no longer matters for something that's done.
const NO_COUNTDOWN_LABEL: Partial<Record<Task['dateCertainty'], string>> = {
  UNKNOWN: 'readiness.badge.unknown',
  SURPRISE: 'readiness.badge.surprise',
};

export function getRemainingTimeLabel(task: Task, now: Date = new Date()): string {
  if (task.progressStatus === 'COMPLETED') return 'N/A';
  // Without a real deadline there is no countdown: saying "3d left" on a guess was misleading.
  const noCountdownKey = NO_COUNTDOWN_LABEL[task.dateCertainty];
  if (noCountdownKey) return translateNow(noCountdownKey);

  const diffMs = getDeadlineMs(task) - now.getTime();
  const absMs = Math.abs(diffMs);

  const days = Math.floor(absMs / MS_PER_DAY);
  const hours = Math.floor((absMs % MS_PER_DAY) / MS_PER_HOUR);

  // Units and sentence in the app language ("3d 4h left", "剩余 3天4小时").
  let amount: string;
  if (days >= 1) {
    amount = hours > 0 ? translateNow('time.daysHours', { days, hours }) : translateNow('time.days', { days });
  } else if (hours >= 1) {
    amount = translateNow('time.hours', { hours });
  } else {
    amount = translateNow('time.underHour');
  }

  return translateNow(diffMs < 0 ? 'time.overdue' : 'time.left', { amount });
}
