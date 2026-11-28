// One dot per graded task: average focus of the sessions belonging to it
// (X axis) against the grade (Y axis). Sessions arrive already attributed to each
// task (session-attribution.util.ts), the same ones the focus effect model
// uses. Pure functions.
import { roundTo } from '../common/round.util';

// Maximum number of dots returned (the most recent tasks).
export const SCATTER_MAX_POINTS = 60;

const FULL_PERCENT = 100;
const DECIMALS = 1;

export interface ScatterTask {
  id: string;
  title: string;
  areaName: string;
  // Task deadline.
  date: Date;
  // Grade normalized 0..1 on the program scale.
  fraction: number;
  // Sessions of this task (linked to it or of the course before the deadline).
  sessions: { minutes: number; focus: number | null }[];
}

export interface ScatterPoint {
  taskId: string;
  title: string;
  areaName: string;
  // Task deadline, "YYYY-MM-DD".
  date: string;
  avgFocus: number;
  ratedMinutes: number;
  gradePercent: number;
}

/** Tasks without any rated session are left out (there is no focus to show). */
export function buildFocusScatter(tasks: ScatterTask[]): ScatterPoint[] {
  const points: ScatterPoint[] = [];
  for (const task of tasks) {
    let ratedMinutes = 0;
    let focusMinutes = 0;
    for (const session of task.sessions) {
      if (session.focus === null || session.minutes <= 0) continue;
      ratedMinutes += session.minutes;
      focusMinutes += session.minutes * session.focus;
    }
    if (ratedMinutes <= 0) continue;

    points.push({
      taskId: task.id,
      title: task.title,
      areaName: task.areaName,
      date: task.date.toISOString().slice(0, 'YYYY-MM-DD'.length),
      avgFocus: roundTo(focusMinutes / ratedMinutes, DECIMALS),
      ratedMinutes: Math.round(ratedMinutes),
      gradePercent: roundTo(task.fraction * FULL_PERCENT, DECIMALS),
    });
  }

  return points
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .slice(0, SCATTER_MAX_POINTS);
}
