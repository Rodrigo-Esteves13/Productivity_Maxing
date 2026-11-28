import type { Task } from '../types/models';
import { isExamTask } from './examMode';
import { hasFirmDate } from './taskReadiness';

// Gap between assessments: the queue of upcoming academic deadlines with how many
// days there are between each one and the previous one (the first counts from today). The
// days are counted by calendar date, not by hours.
//
// Three views: only tests/exams, only assignments (hand-ins), or both together.
// A two-phase assignment gives two stops: the hand-in and the presentation.

export type GapTone = 'tight' | 'short' | 'roomy';
export type GapMode = 'all' | 'tests' | 'work';
export type StopKind = 'test' | 'due' | 'handIn' | 'presentation';

export interface GapStop {
  /** Unique per stop (a two-phase task has two). */
  id: string;
  task: Task;
  kind: StopKind;
  dayKey: string;
  /** Days from today to this stop. */
  fromToday: number;
  /** Days since the previous stop (the first one: since today). */
  gap: number;
  tone: GapTone;
  /** The previous one is the hand-in of this same task: not a squeeze between assessments. */
  followsOwnHandIn: boolean;
}

export interface DeadlineGaps {
  stops: GapStop[];
  /** Smallest gap between two different assessments (null with fewer than two). */
  tightest: GapStop | null;
  /** Average days between consecutive assessments (null with fewer than two). */
  averageGap: number | null;
}

// Up to 2 days between assessments is tight; up to 5 is short.
export const TIGHT_GAP_DAYS = 2;
export const SHORT_GAP_DAYS = 5;
/** Queue cap (the calculations use the whole queue, not only what is visible). */
export const MAX_GAP_STOPS = 40;

const COMPLETED_STATUS: Task['progressStatus'] = 'COMPLETED';
const MS_PER_DAY = 24 * 60 * 60 * 1000;

function daysBetween(fromKey: string, toKey: string): number {
  return Math.round((Date.parse(`${toKey}T00:00:00Z`) - Date.parse(`${fromKey}T00:00:00Z`)) / MS_PER_DAY);
}

export function gapTone(days: number): GapTone {
  if (days <= TIGHT_GAP_DAYS) return 'tight';
  if (days <= SHORT_GAP_DAYS) return 'short';
  return 'roomy';
}

// Deadlines of a task that enter the view. Spaced revisions have an academic
// type but are not assessments.
function deadlinesOf(task: Task, mode: GapMode): { kind: StopKind; dayKey: string }[] {
  if (task.progressStatus === COMPLETED_STATUS || !hasFirmDate(task)) return [];
  const day = task.date.slice(0, 10);
  if (isExamTask(task)) return mode === 'work' ? [] : [{ kind: 'test', dayKey: day }];
  if (mode === 'tests' || !task.academicType || task.spacedReviewOfTaskId) return [];
  if (task.submissionDate) {
    return [
      { kind: 'handIn', dayKey: task.submissionDate.slice(0, 10) },
      { kind: 'presentation', dayKey: day },
    ];
  }
  return [{ kind: 'due', dayKey: day }];
}

export function buildDeadlineGaps(tasks: Task[], todayKey: string, mode: GapMode = 'all'): DeadlineGaps {
  const upcoming = tasks
    .flatMap((task) => deadlinesOf(task, mode).map((d) => ({ ...d, task })))
    .filter((d) => d.dayKey >= todayKey)
    // Same day: tests first, then by task order.
    .sort(
      (a, b) =>
        a.dayKey.localeCompare(b.dayKey) ||
        Number(b.kind === 'test') - Number(a.kind === 'test') ||
        a.task.date.localeCompare(b.task.date),
    )
    .slice(0, MAX_GAP_STOPS);

  let previousDay = todayKey;
  let previousTaskId: string | null = null;
  const stops = upcoming.map((d): GapStop => {
    const gap = daysBetween(previousDay, d.dayKey);
    const followsOwnHandIn = d.kind === 'presentation' && previousTaskId === d.task.id;
    previousDay = d.dayKey;
    previousTaskId = d.task.id;
    return {
      id: `${d.task.id}:${d.kind}`,
      task: d.task,
      kind: d.kind,
      dayKey: d.dayKey,
      fromToday: daysBetween(todayKey, d.dayKey),
      gap,
      tone: gapTone(gap),
      followsOwnHandIn,
    };
  });

  // Gaps between assessments (excluding the first, which is since today, and that of a
  // presentation right after its own hand-in).
  const between = stops.slice(1).filter((stop) => !stop.followsOwnHandIn);
  const tightest = between.reduce<GapStop | null>((min, stop) => (!min || stop.gap < min.gap ? stop : min), null);
  const averageGap =
    between.length > 0 ? Math.round((between.reduce((sum, stop) => sum + stop.gap, 0) / between.length) * 10) / 10 : null;

  return { stops, tightest, averageGap };
}
