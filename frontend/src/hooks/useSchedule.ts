import { useCallback, useEffect, useMemo, useState } from 'react';
import { getSchedule, setClassAttendance, setClassCancelled } from '../api/scheduleService';
import { isRequestCanceled } from '../lib/abortable';
import type { ClassOccurrence } from '../types/models';
import { startOfWeek, todayUtcAnchored } from '../lib/weekDates';
import { toDateKey } from '../lib/dateKey';
import { translateNow } from '../i18n/translate';

// HISTORICAL BUG (Sep/2026): this function and toDateKey() used to mix date
// arithmetic in local time (getDay/setDate/setHours) with serialization in UTC
// (toISOString) - in Portugal, which is at UTC+1 in summer time, local
// midnight is 23:00 UTC of the PREVIOUS day, so
// toDateKey(startOfWeek(today)) always gave yesterday. This shifted the whole
// week by one day (all classes appeared under the wrong column). Fix: always
// build and handle dates in UTC (Date.UTC/getUTCDay/setUTCDate), never with
// the local equivalents - same convention already used in getLisbonNow() in
// StudyPlanService (backend) and in formatDayLabel() in StudyPlanCard
// (frontend).

// Fetches one week of ClassOccurrence at a time, with previous/next
// navigation - same idea as PeriodSelector for navigating between dashboards,
// applied here to timetable weeks.
export function useSchedule(initialWeekStart: Date = todayUtcAnchored()) {
  const [weekStart, setWeekStart] = useState(startOfWeek(initialWeekStart));
  const [occurrences, setOccurrences] = useState<ClassOccurrence[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  const weekEnd = useMemo(() => {
    const end = new Date(weekStart);
    end.setUTCDate(end.getUTCDate() + 6);
    return end;
  }, [weekStart]);

  const fetchWeek = useCallback(
    async (signal?: AbortSignal) => {
      try {
        setIsLoading(true);
        setError('');
        const data = await getSchedule(toDateKey(weekStart), toDateKey(weekEnd), signal);
        setOccurrences(data);
        setIsLoading(false);
      } catch (caught) {
        // Changing week quickly cancels the previous one: not an error.
        if (isRequestCanceled(caught)) return;
        setError(translateNow('hook.couldNotLoadTheSchedule'));
        setIsLoading(false);
      }
    },
    [weekStart, weekEnd],
  );

  useEffect(() => {
    const controller = new AbortController();
    void fetchWeek(controller.signal);
    return () => controller.abort();
  }, [fetchWeek]);

  const goToPreviousWeek = () => {
    const prev = new Date(weekStart);
    prev.setUTCDate(prev.getUTCDate() - 7);
    setWeekStart(prev);
  };

  const goToNextWeek = () => {
    const next = new Date(weekStart);
    next.setUTCDate(next.getUTCDate() + 7);
    setWeekStart(next);
  };

  const goToCurrentWeek = () => setWeekStart(startOfWeek(todayUtcAnchored()));

  // Attendance marked in the grid: optimistic, goes back to the previous value if
  // the PATCH fails. Returns whether it saved, so the caller can warn.
  const setAttendance = useCallback(
    async (occurrence: ClassOccurrence, attended: boolean | null): Promise<boolean> => {
      const apply = (value: boolean | null) =>
        setOccurrences((prev) =>
          prev.map((o) => (o.id === occurrence.id ? { ...o, attended: value } : o)),
        );
      apply(attended);
      try {
        await setClassAttendance(occurrence.id, attended);
        return true;
      } catch {
        apply(occurrence.attended ?? null);
        return false;
      }
    },
    [],
  );

  // Teacher absent / class cancelled (or undo). Optimistic like attendance; the
  // attendance stays saved on the server (it just stops counting).
  const setCancelled = useCallback(
    async (occurrence: ClassOccurrence, cancelled: boolean): Promise<boolean> => {
      const apply = (value: boolean) =>
        setOccurrences((prev) => prev.map((o) => (o.id === occurrence.id ? { ...o, cancelled: value } : o)));
      apply(cancelled);
      try {
        await setClassCancelled(occurrence.id, cancelled);
        return true;
      } catch {
        apply(occurrence.cancelled ?? false);
        return false;
      }
    },
    [],
  );

  return {
    weekStart,
    weekEnd,
    occurrences,
    isLoading,
    error,
    refetch: () => fetchWeek(),
    goToPreviousWeek,
    goToNextWeek,
    goToCurrentWeek,
    setAttendance,
    setCancelled,
  };
}
