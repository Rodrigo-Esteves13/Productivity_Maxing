import { useEffect, useRef, useState } from 'react';
import { getTodayTasks } from '../api/studySessionsService';
import { getSchedule } from '../api/scheduleService';
import { getWorkShiftRange } from '../api/workShiftsService';
import { getStudyPlan } from '../api/studyPlanService';
import { cachedQuery, type QueryOptions } from '../api/queryCache';
import { mergeAgenda, type AgendaItem } from '../lib/agenda';
import { toDateKey } from '../lib/dateKey';
import { todayUtcAnchored } from '../lib/weekDates';
import type { StudyPlanSuggestion, Task } from '../types/models';

// Only today: the study plan is the heaviest request, and here only
// today's blocks matter.
const STUDY_PLAN_DAYS = 1;

// The "Today" card and the daily digest mount at the same time on the Dashboard
// and request exactly the same (F-09): they share a single result for 30 s.
// Any write clears the cache (see mutationInvalidation.ts).
const TODAY_FRESH_MS = 30_000;

export interface TodayOverview {
  dueToday: Task[];
  agenda: AgendaItem[];
  studyBlocks: StudyPlanSuggestion[];
}

const TODAY_QUERY: QueryOptions<TodayOverview> = {
  freshMs: TODAY_FRESH_MS,
  staleMs: TODAY_FRESH_MS,
  clone: (overview) => structuredClone(overview),
};

const valueOr = <T,>(result: PromiseSettledResult<T>, fallback: T): T =>
  result.status === 'fulfilled' ? result.value : fallback;

// Everything failed: not cached (the next request tries again).
class TodayOverviewUnavailable extends Error {}

async function fetchTodayOverview(dateKey: string, signal: AbortSignal): Promise<TodayOverview> {
  const [due, classes, shifts, plan] = await Promise.allSettled([
    getTodayTasks(),
    getSchedule(dateKey, dateKey, signal),
    getWorkShiftRange(dateKey, dateKey),
    getStudyPlan(STUDY_PLAN_DAYS, signal),
  ]);
  if ([due, classes, shifts, plan].every((result) => result.status === 'rejected')) {
    throw new TodayOverviewUnavailable();
  }
  return {
    dueToday: valueOr(due, []),
    // Cancelled class (teacher was absent) does not go into "today".
    agenda: mergeAgenda(
      valueOr(classes, []).filter((c) => !c.cancelled),
      valueOr(shifts, []),
    ),
    studyBlocks: plan.status === 'fulfilled' ? plan.value.suggestions : [],
  };
}

// "Not run yet" marker (undefined and null are valid keys).
const NOT_RUN = Symbol('not-run');

// Data of the "Today" card: tasks due today (/tasks/today), today's classes and
// shifts and the study blocks of the plan. Each part is best-effort:
// if one fails the card shows the others; if all fail it stays null and the
// card does not show (like StudyCapacityCard).
// `refreshKey` (optional): when it changes, requests again silently (the card
// keeps what it had), always from the network. The daily digest does not pass it:
// it only reads once, and reuses the card's request.
export function useTodayOverview(refreshKey?: string | null) {
  const [overview, setOverview] = useState<TodayOverview | null>(null);
  const lastKey = useRef<string | null | undefined | typeof NOT_RUN>(NOT_RUN);

  useEffect(() => {
    const controller = new AbortController();
    const dateKey = toDateKey(todayUtcAnchored());
    // First read (or the same key again, e.g. StrictMode): may come from the
    // cache. New key: the data changed, goes to the network.
    const force = lastKey.current !== NOT_RUN && lastKey.current !== refreshKey;
    lastKey.current = refreshKey;
    cachedQuery(`today|${dateKey}`, (signal) => fetchTodayOverview(dateKey, signal), TODAY_QUERY, {
      signal: controller.signal,
      force,
    }).then(
      (result) => {
        if (!controller.signal.aborted) setOverview(result);
      },
      () => {
        // Everything failed or was cancelled: keeps what was there.
      },
    );
    return () => controller.abort();
  }, [refreshKey]);

  return overview;
}
