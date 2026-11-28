import { Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import type { RatedSession } from '../common/session-minutes.util';
import { MS_PER_DAY, MS_PER_SECOND } from '../common/time.constants';
import { PREDICTION_HISTORY_WINDOW_DAYS } from './prediction.constants';

// B-34: study time per task summed in Postgres, instead of loading every
// nested session (studySessions in the select) of all tasks of the user.
//
// One row per (task, focus rating): the sum of the durations of those
// sessions. The focus weight (FOCUS_WEIGHT_BY_RATING) depends only on the
// rating, so summing by rating first and weighting afterwards gives the same total as
// weighting session by session. Rounding and the fallback to recalled
// time remain in the functions of common/session-minutes.util.ts.

export interface TaskRatingSecondsRow {
  taskId: string;
  focusRating: number | null;
  seconds: number | null;
}

// No per-session GREATEST, like sumSessionMinutes (which sums the differences and
// only then clamps to 0).
export function taskSessionSecondsSql(
  userId: string,
  taskIds: string[],
): Prisma.Sql {
  return Prisma.sql`
    SELECT s."taskId" AS "taskId",
           s."focusRating" AS "focusRating",
           SUM(EXTRACT(EPOCH FROM (s."endedAt" - s."startedAt")))::float8 AS "seconds"
    FROM "StudySession" s
    WHERE s."userId" = ${userId}
      AND s."endedAt" IS NOT NULL
      AND s."taskId" = ANY(${taskIds}::text[])
    GROUP BY s."taskId", s."focusRating"`;
}

// Arbitrary start of the aggregated "sessions": only the duration matters.
const AGGREGATE_SESSION_START = new Date(0);

/**
 * Finished sessions of each task, already aggregated: each element merges all
 * sessions of that task with the same rating into one, with the duration summed.
 * Directly serves resolveStudyMinutes / resolveFocusedStudyMinutes.
 */
export async function loadAggregatedTaskSessions(
  prisma: PrismaService,
  userId: string,
  taskIds: string[],
): Promise<Map<string, RatedSession[]>> {
  const byTask = new Map<string, RatedSession[]>();
  if (taskIds.length === 0) return byTask;

  const rows = await prisma.$queryRaw<TaskRatingSecondsRow[]>(
    taskSessionSecondsSql(userId, taskIds),
  );
  for (const row of rows) {
    const durationMs = Math.round(Number(row.seconds ?? 0) * MS_PER_SECOND);
    const sessions = byTask.get(row.taskId) ?? [];
    sessions.push({
      startedAt: AGGREGATE_SESSION_START,
      endedAt: new Date(AGGREGATE_SESSION_START.getTime() + durationMs),
      focusRating: row.focusRating === null ? null : Number(row.focusRating),
    });
    byTask.set(row.taskId, sessions);
  }
  return byTask;
}

/**
 * History window of the models (PREDICTION_HISTORY_WINDOW_DAYS): tasks
 * completed within it, or without completedAt (not completed, or old ones from
 * before the field existed) with a date within it. Use inside AND: [...].
 */
export function recentHistoryWhere(
  now: Date = new Date(),
): Prisma.TaskWhereInput {
  const since = new Date(
    now.getTime() - PREDICTION_HISTORY_WINDOW_DAYS * MS_PER_DAY,
  );
  return {
    OR: [
      { completedAt: { gte: since } },
      { completedAt: null, date: { gte: since } },
    ],
  };
}
