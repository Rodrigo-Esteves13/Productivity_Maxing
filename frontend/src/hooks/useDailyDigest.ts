import { useEffect, useMemo, useState } from 'react';
import { getUserTasks } from '../api/tasksService';
import { useAcademic } from '../context/useAcademic';
import { buildDigest, countOverdue, nearestExam, type DigestLine } from '../lib/dailyDigest';
import { useTodayOverview } from './useTodayOverview';
import type { Task } from '../types/models';

// If the "Hoje" card never responds, carries on without it.
const OVERVIEW_WAIT_MS = 4000;

const COMPLETED: Task['progressStatus'] = 'COMPLETED';

// Daily digest lines from data that already exists ("Hoje" card and task
// list). undefined = loading; null = nothing to say. Only mount when the
// digest can actually appear: it makes requests.
export function useDailyDigest(now: Date): DigestLine[] | null | undefined {
  const overview = useTodayOverview();
  const [tasks, setTasks] = useState<Task[] | null | undefined>(undefined);
  // The same period the Dashboard (where the digest appears) requests: both
  // reads share the request and the task cache (F-09). Without a chosen period
  // (e.g. "all programs"), the server active period.
  const { activePeriod, isLoading: isAcademicLoading } = useAcademic();
  const periodId = activePeriod?.id;

  const [overviewGaveUp, setOverviewGaveUp] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setOverviewGaveUp(true), OVERVIEW_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (isAcademicLoading) return undefined;
    const controller = new AbortController();
    getUserTasks(periodId, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setTasks(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setTasks(null);
      });
    return () => controller.abort();
  }, [isAcademicLoading, periodId]);

  return useMemo(() => {
    if (tasks === undefined || (!overview && !overviewGaveUp)) return undefined;
    if (!overview && !tasks) return null;
    return buildDigest({
      dueToday: (overview?.dueToday ?? []).filter((task) => task.progressStatus !== COMPLETED).length,
      overdue: tasks ? countOverdue(tasks, now) : 0,
      classesToday: (overview?.agenda ?? []).filter((item) => item.kind === 'class').length,
      exam: tasks ? nearestExam(tasks, now) : null,
    });
  }, [overview, overviewGaveUp, tasks, now]);
}
