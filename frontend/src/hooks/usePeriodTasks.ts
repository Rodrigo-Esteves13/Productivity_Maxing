import { useCallback, useEffect, useRef, useState } from 'react';
import { getUserTasks } from '../api/tasksService';
import { subscribeToRevalidatedTasks } from '../api/catalogCache';
import type { Task } from '../types/models';
import { isRequestCanceled } from '../lib/abortable';
import * as bus from '../lib/bus';

interface LoadedPeriod {
  period: string | undefined;
}

// The tasks of the chosen period (Dashboard and Tasks page).
// - Only the first load (or after an error) shows isLoading.
// - When changing period, the old tasks stay on screen with isStale=true until
//   the new ones arrive. While isStale, whoever shows them must block the
//   actions (see components/UI/StaleRegion): they are not of the chosen
//   period.
// - If the list came from an old cache copy, the revalidated one comes in
//   without a skeleton. A write in between drops that revalidation
//   (queryCache.ts), so it never overwrites a newer local change.
// - A failed request erases the list: data of another period never passes as
//   the new one.
export function usePeriodTasks(periodParam: string | undefined, isAcademicLoading: boolean) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loaded, setLoaded] = useState<LoadedPeriod | null>(null);
  const [hasError, setHasError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const periodRef = useRef(periodParam);
  const refreshRef = useRef<AbortController | null>(null);

  // While AcademicContext has not resolved, periodParam is undefined: waiting
  // avoids a useless (and discarded) fetch.
  useEffect(() => {
    periodRef.current = periodParam;
    if (isAcademicLoading) return;
    // Changing period cancels the previous request: a slow response from the old
    // period can never overwrite that of the new period.
    const controller = new AbortController();
    setHasError(false);
    async function load() {
      try {
        const data = await getUserTasks(periodParam, controller.signal);
        if (controller.signal.aborted) return;
        setTasks(data);
        setLoaded({ period: periodParam });
      } catch (error) {
        if (controller.signal.aborted || isRequestCanceled(error)) return;
        console.error('Failed to load tasks', error);
        setTasks([]);
        setLoaded(null);
        setHasError(true);
      }
    }
    // Before the request: the old copy and its revalidation start together.
    const unsubscribe = subscribeToRevalidatedTasks(periodParam, setTasks);
    void load();
    return () => {
      unsubscribe();
      controller.abort();
      refreshRef.current?.abort();
    };
  }, [periodParam, isAcademicLoading, attempt]);

  // "Did you finish on time?" answered: the lists and the on-time rate change
  // right away.
  useEffect(
    () =>
      bus.on('tasks:onTimeSaved', (saved) =>
        setTasks((prev) => prev.map((t) => (t.id === saved.id ? { ...t, ...saved } : t))),
      ),
    [],
  );

  // Reads again without a skeleton (after an import or a write that failed
  // midway). A new request cancels the previous one; changing period or
  // unmounting does too.
  const refreshTasks = useCallback(async () => {
    // The period has already changed: the new one's load handles that.
    if (periodRef.current !== periodParam) return;
    refreshRef.current?.abort();
    const controller = new AbortController();
    refreshRef.current = controller;
    try {
      const data = await getUserTasks(periodParam, controller.signal);
      if (!controller.signal.aborted) setTasks(data);
    } catch (error) {
      if (controller.signal.aborted || isRequestCanceled(error)) return;
      console.error('Failed to refresh tasks', error);
    }
  }, [periodParam]);

  const reload = useCallback(() => {
    setHasError(false);
    setAttempt((n) => n + 1);
  }, []);

  return {
    tasks,
    setTasks,
    isLoading: loaded === null && !hasError,
    isStale: loaded !== null && loaded.period !== periodParam,
    // Period the tasks on screen belong to.
    dataPeriod: loaded?.period,
    hasError,
    refreshTasks,
    reload,
  };
}
