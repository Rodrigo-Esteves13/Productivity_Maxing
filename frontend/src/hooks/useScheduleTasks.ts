import { useCallback, useEffect, useRef, useState } from 'react';
import { getUserTasks } from '../api/tasksService';
import { isRequestCanceled } from '../lib/abortable';
import { translateNow } from '../i18n/translate';
import { TASK_DOMAINS } from '../lib/domainEvents';
import type { Task } from '../types/models';
import { useDomainVersion } from './useDomainVersion';

// 'all' = tasks of all periods (see getUserTasks): when moving to weeks or
// months of another semester that semester's deadlines also appear.
const ALL_PERIODS = 'all';

export interface ScheduleTasksState {
  tasks: Task[];
  isLoading: boolean;
  error: string;
  /** Try again after a failure. */
  reload: () => void;
}

// Task deadlines for the timetable (week and month view). The backend does not
// filter tasks by dates, so everything comes at once: the hook lives on the
// page (Schedule.tsx), so switching view does not repeat the request. Requests
// again, silently, when tasks change on another card.
export function useScheduleTasks(): ScheduleTasksState {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const tasksVersion = useDomainVersion(TASK_DOMAINS);
  const hasTasksRef = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    getUserTasks(ALL_PERIODS, controller.signal)
      .then((data) => {
        hasTasksRef.current = true;
        setTasks(data);
        setError('');
        setIsLoading(false);
      })
      .catch((caught: unknown) => {
        if (isRequestCanceled(caught)) return;
        // A failed refresh keeps the deadlines already on screen.
        if (!hasTasksRef.current) setError(translateNow('hook.couldNotLoadTheSchedule'));
        setIsLoading(false);
      });
    return () => controller.abort();
  }, [tasksVersion, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  return { tasks, isLoading, error, reload };
}
