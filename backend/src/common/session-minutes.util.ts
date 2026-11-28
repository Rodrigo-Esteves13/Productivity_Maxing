import type { Prisma } from '@prisma/client';
import { MS_PER_MINUTE } from './time.constants';

// Sum, in minutes, of already finished study sessions. Shared between
// PredictionService (training/accuracy) and StudyPlanService (time already
// invested in each task), which would otherwise each have their own copy.
export function sumSessionMinutes(
  sessions: { startedAt: Date; endedAt: Date | null }[],
): number {
  let total = 0;
  for (const session of sessions) {
    if (!session.endedAt) continue;
    total +=
      (session.endedAt.getTime() - session.startedAt.getTime()) / MS_PER_MINUTE;
  }
  return Math.round(Math.max(0, total));
}

/**
 * Study time of a task: the real sessions, and only if there are none, the
 * approximate time written from memory (recalledStudyMinutes).
 */
export function resolveStudyMinutes(
  sessions: { startedAt: Date; endedAt: Date | null }[],
  recalledStudyMinutes: number | null | undefined,
): number {
  const logged = sumSessionMinutes(sessions);
  if (logged > 0) return logged;
  return recalledStudyMinutes && recalledStudyMinutes > 0
    ? recalledStudyMinutes
    : 0;
}

/**
 * Filter "this task has known study time" (finished session or recalled
 * time). Use inside AND: [...], because the caller may already have its
 * own OR.
 */
export function hasStudyTimeWhere(): Prisma.TaskWhereInput {
  return {
    OR: [
      { studySessions: { some: { endedAt: { not: null } } } },
      { recalledStudyMinutes: { gt: 0 } },
    ],
  };
}

// Weight of each focus rating (1 to 5, given when stopping the session) in the
// "effective" study time. Only discounts distracted minutes: 4 and 5 count in
// full and a session WITHOUT a rating (not answered, or created by hand) too,
// so that those who never rate are not penalized. Values here, in a single
// place, to adjust the curve without touching the services.
export const FOCUS_WEIGHT_BY_RATING: Readonly<Record<number, number>> = {
  1: 0.5,
  2: 0.7,
  3: 0.85,
  4: 1,
  5: 1,
};
const NEUTRAL_FOCUS_WEIGHT = 1;

export function focusWeight(rating: number | null | undefined): number {
  if (rating === null || rating === undefined) return NEUTRAL_FOCUS_WEIGHT;
  return FOCUS_WEIGHT_BY_RATING[rating] ?? NEUTRAL_FOCUS_WEIGHT;
}

export interface RatedSession {
  startedAt: Date;
  endedAt: Date | null;
  focusRating?: number | null;
}

/** Like sumSessionMinutes, but each session weighs by its focus. */
export function sumFocusedSessionMinutes(sessions: RatedSession[]): number {
  let total = 0;
  for (const session of sessions) {
    if (!session.endedAt) continue;
    const minutes =
      (session.endedAt.getTime() - session.startedAt.getTime()) / MS_PER_MINUTE;
    total += minutes * focusWeight(session.focusRating);
  }
  return Math.round(Math.max(0, total));
}

/**
 * Like resolveStudyMinutes, but with sessions weighted by focus.
 * Use where the question is "how much EFFECTIVE study did this task need"
 * (prediction training, study plan, grade projection). For "how much clock
 * time did I spend" (estimate accuracy, calibration) keep using
 * resolveStudyMinutes.
 */
export function resolveFocusedStudyMinutes(
  sessions: RatedSession[],
  recalledStudyMinutes: number | null | undefined,
): number {
  const logged = sumFocusedSessionMinutes(sessions);
  if (logged > 0) return logged;
  return recalledStudyMinutes && recalledStudyMinutes > 0
    ? recalledStudyMinutes
    : 0;
}
