import type { Task } from '../types/models';
import { getDateStatus } from '../utils/taskDateStatus';
import { taskDayKey, todayKey as localTodayKey } from './dateKey';
import { upcomingExams } from './examMode';
import { MS_PER_DAY } from './timeConstants';

// Daily digest (once a day, on the Dashboard). Everything here is pure: "now"
// comes in as a parameter so tests can fix the day.

/** Beyond this the next test is no longer news of the day. */
export const EXAM_HORIZON_DAYS = 30;

const SLOT_KEY_PREFIX = 'pm-daily-digest-';

export interface DigestLine {
  /** i18n key (dailyDigest namespace). */
  key: string;
  params: Record<string, string | number>;
}

export interface DigestInput {
  dueToday: number;
  overdue: number;
  classesToday: number;
  /** Next test/exam and how many days are left (0 = today); null if none. */
  exam: { title: string; days: number } | null;
}

const MAX_LINES = 3;

/** Digest lines in fixed order: tasks, test, classes. null = nothing to say. */
export function buildDigest(input: DigestInput): DigestLine[] | null {
  const lines: DigestLine[] = [];
  const { dueToday, overdue, classesToday, exam } = input;

  if (dueToday > 0 && overdue > 0) {
    lines.push({ key: 'dailyDigest.tasksBoth', params: { due: dueToday, overdue } });
  } else if (dueToday > 0) {
    lines.push({ key: 'dailyDigest.tasksDue', params: { count: dueToday } });
  } else if (overdue > 0) {
    lines.push({ key: 'dailyDigest.tasksOverdue', params: { count: overdue } });
  }

  if (exam) {
    if (exam.days <= 0) lines.push({ key: 'dailyDigest.examToday', params: { title: exam.title } });
    else if (exam.days === 1) lines.push({ key: 'dailyDigest.examTomorrow', params: { title: exam.title } });
    else lines.push({ key: 'dailyDigest.examSoon', params: { title: exam.title, days: exam.days } });
  }

  if (classesToday > 0) {
    lines.push({ key: 'dailyDigest.classes', params: { count: classesToday } });
  }

  return lines.length > 0 ? lines.slice(0, MAX_LINES) : null;
}

function dayNumber(key: string): number {
  return Math.round(Date.parse(`${key}T00:00:00Z`) / MS_PER_DAY);
}

/** Calendar days until the task date (local/UTC key like the rest of the app). */
export function daysUntilTask(task: Task, now: Date): number {
  return dayNumber(taskDayKey(new Date(task.date))) - dayNumber(localTodayKey(now));
}

/** Closest test/exam within the horizon, or null. */
export function nearestExam(tasks: Task[], now: Date): DigestInput['exam'] {
  const next = upcomingExams(tasks, localTodayKey(now))[0];
  if (!next) return null;
  const days = daysUntilTask(next, now);
  return days <= EXAM_HORIZON_DAYS ? { title: next.title, days } : null;
}

/** Pending tasks whose day has already passed. */
export function countOverdue(tasks: Task[], now: Date): number {
  return tasks.filter((task) => getDateStatus(task, now) === 'overdue').length;
}

// -- Daily slot (localStorage, this device only) ----

function slotKey(dayKey: string): string {
  return `${SLOT_KEY_PREFIX}${dayKey}`;
}

export function isSlotUsed(dayKey: string): boolean {
  try {
    return localStorage.getItem(slotKey(dayKey)) !== null;
  } catch {
    return false;
  }
}

/** Marks the day as used and deletes the marks of previous days. */
export function consumeSlot(dayKey: string): void {
  try {
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const key = localStorage.key(i);
      if (key?.startsWith(SLOT_KEY_PREFIX)) localStorage.removeItem(key);
    }
    localStorage.setItem(slotKey(dayKey), '1');
  } catch {
    // No storage: the digest may show again on a reload; nothing breaks.
  }
}

export function clearSlot(dayKey: string): void {
  try {
    localStorage.removeItem(slotKey(dayKey));
  } catch {
    // Best-effort.
  }
}
