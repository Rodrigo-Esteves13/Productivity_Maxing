import type { Task } from '../types/models';

// Timeline view (simple Gantt): one bar per open task, from when it opens
// (availableFrom, or today) to the deadline. Pure and DOM-free, testable on its own.
export const TIMELINE_WINDOW_DAYS = 56;
export const TIMELINE_WEEK_DAYS = 7;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const PERCENT = 100;
// A single-day bar is still visible.
const MIN_BAR_PCT = 1.5;
const FIRM_CERTAINTIES = ['EXACT', 'APPROXIMATE'];

export interface TimelineRow {
  task: Task;
  leftPct: number;
  widthPct: number;
  overdue: boolean;
  // The deadline falls after the window: the bar runs to the end and the rest is clipped.
  clippedEnd: boolean;
}

export interface TimelineModel {
  windowStart: Date;
  weekStarts: { label: Date; leftPct: number }[];
  rows: TimelineRow[];
}

function startOfDayUtc(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

function dayIndex(iso: string, origin: number): number {
  const d = new Date(iso);
  return Math.floor((startOfDayUtc(d) - origin) / MS_PER_DAY);
}

export function buildTimeline(tasks: Task[], now: Date = new Date()): TimelineModel {
  const origin = startOfDayUtc(now);
  const total = TIMELINE_WINDOW_DAYS;
  const rows: TimelineRow[] = [];

  for (const task of tasks) {
    if (task.progressStatus === 'COMPLETED') continue;
    if (!FIRM_CERTAINTIES.includes(task.dateCertainty)) continue;
    const endDay = dayIndex(task.date, origin);
    const overdue = endDay < 0;
    // When overdue a one-day bar is shown at the start, it does not disappear.
    const rawStart = task.availableFrom ? dayIndex(task.availableFrom, origin) : 0;
    const start = Math.min(Math.max(rawStart, 0), total - 1);
    const end = Math.min(Math.max(endDay, start), total - 1);
    if (!overdue && rawStart >= total) continue;
    const span = end - start + 1;
    rows.push({
      task,
      leftPct: (start / total) * PERCENT,
      widthPct: Math.max((span / total) * PERCENT, MIN_BAR_PCT),
      overdue,
      clippedEnd: endDay >= total,
    });
  }

  rows.sort((a, b) => new Date(a.task.date).getTime() - new Date(b.task.date).getTime());

  const weekStarts: TimelineModel['weekStarts'] = [];
  for (let day = 0; day < total; day += TIMELINE_WEEK_DAYS) {
    weekStarts.push({ label: new Date(origin + day * MS_PER_DAY), leftPct: (day / total) * PERCENT });
  }
  return { windowStart: new Date(origin), weekStarts, rows };
}
