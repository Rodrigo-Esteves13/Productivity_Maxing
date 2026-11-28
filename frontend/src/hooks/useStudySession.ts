import { useCallback, useEffect, useState } from 'react';
import { getUserAreas } from '../api/areasService';
import { getUserTasks } from '../api/tasksService';
import type { Area, Task } from '../types/models';
import { useActiveStudySession } from '../context/useActiveStudySession';
import { translateNow } from '../i18n/translate';

// The active-session part (activeSession/start/stop) now
// lives in StudySessionProvider (see src/context) - shared with
// GlobalStudyTimer.tsx, the mini timer visible on every page, so it and
// the Focus page's full widget are always looking at exactly the same
// running session instead of two independent pollers. This hook adds only
// what's specific to the Focus page itself: the areas/tasks pickers used
// to start a new session.
export function useStudySession() {
  const {
    activeSession,
    isSubmitting,
    error: sessionError,
    start,
    stop,
  } = useActiveStudySession();

  // ALL pending tasks (not only today's). Studying ahead for a future
  // test or deadline is the normal case, not the exception (see
  // Rodrigo's request: "I don't study for a test on the day itself"). The
  // Today's Plan (useTodayPlan) still exists for what IS only for
  // today; this is a separate, deliberately broader list.
  const [areas, setAreas] = useState<Area[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchInitialData = useCallback(async () => {
    try {
      setIsLoading(true);
      setError('');
      // getUserTasks() without periodId = the user's active period (same default
      // as the rest of the app). It makes no sense to offer tasks here from
      // old semesters that are already archived.
      const [areasData, tasksData] = await Promise.all([
        getUserAreas(),
        getUserTasks(),
      ]);
      // Area is a global catalog (schema.prisma: no periodId and no
      // programId, it serves both courses and "Natação",
      // "Condução", etc.), so there is no way to filter "this semester's
      // courses" directly on the table. The signal that exists is
      // indirect: which Areas have at least one task in the active period
      // (tasksData already comes filtered to that period, see getUserTasks()
      // above). A new course with no tasks yet does not show up here. That is
      // the real limitation of this approach without touching the schema.
      const areaIdsInPeriod = new Set(tasksData.map((t) => t.areaId));
      setAreas(areasData.filter((a) => areaIdsInPeriod.has(a.id)));
      setTasks(
        tasksData
          .filter((t) => t.progressStatus !== 'COMPLETED')
          .sort((a, b) => a.date.localeCompare(b.date)),
      );
    } catch {
      setError(translateNow('hook.couldNotLoadTheStudySession'));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchInitialData();
  }, [fetchInitialData]);

  return {
    activeSession,
    areas,
    tasks,
    isLoading,
    isSubmitting,
    error: error || sessionError,
    start,
    stop,
  };
}
