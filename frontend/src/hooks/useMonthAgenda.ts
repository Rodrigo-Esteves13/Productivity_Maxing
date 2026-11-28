import { useCallback, useEffect, useMemo, useState } from 'react';
import { getSchedule } from '../api/scheduleService';
import { isRequestCanceled } from '../lib/abortable';
import { addUtcMonths, monthGridDays, startOfMonth } from '../lib/monthGrid';
import { buildMonthAgenda } from '../lib/monthAgenda';
import { todayUtcAnchored } from '../lib/weekDates';
import { translateNow } from '../i18n/translate';
import type { ClassOccurrence } from '../types/models';
import { useWorkShiftRange } from './useWorkShiftRange';
import type { ScheduleTasksState } from './useScheduleTasks';

// Data of the month view: the same classes (/schedule) and shifts
// (/work-shifts/range) as the weekly grid, only for the 4 to 6 weeks of the
// month grid, plus the task deadlines (useScheduleTasks, on the page).
export function useMonthAgenda(initialDate: Date, refreshKey: number, scheduleTasks: ScheduleTasksState) {
  const [monthStart, setMonthStart] = useState(() => startOfMonth(initialDate));
  const [classes, setClasses] = useState<ClassOccurrence[]>([]);
  const [isLoadingClasses, setIsLoadingClasses] = useState(true);
  const [classesError, setClassesError] = useState('');
  const { tasks, isLoading: isLoadingTasks, error: tasksError } = scheduleTasks;

  const days = useMemo(() => monthGridDays(monthStart), [monthStart]);
  const fromKey = days[0].key;
  const toKey = days[days.length - 1].key;

  const fetchClasses = useCallback(
    async (signal?: AbortSignal) => {
      try {
        setIsLoadingClasses(true);
        setClassesError('');
        // Cancelled classes (teacher absent) are only struck through in the week.
        setClasses((await getSchedule(fromKey, toKey, signal)).filter((c) => !c.cancelled));
        setIsLoadingClasses(false);
      } catch (caught) {
        // Changing month quickly cancels the previous request: not an error.
        if (isRequestCanceled(caught)) return;
        setClassesError(translateNow('hook.couldNotLoadTheSchedule'));
        setIsLoadingClasses(false);
      }
    },
    [fromKey, toKey],
  );

  useEffect(() => {
    const controller = new AbortController();
    void fetchClasses(controller.signal);
    return () => controller.abort();
  }, [fetchClasses, refreshKey]);

  const shifts = useWorkShiftRange(fromKey, toKey, refreshKey);

  const chipsByDay = useMemo(() => {
    const visible = tasks.filter((task) => {
      const key = task.date.slice(0, 10);
      return key >= fromKey && key <= toKey;
    });
    return buildMonthAgenda(visible, classes, shifts);
  }, [tasks, classes, shifts, fromKey, toKey]);

  const goToPreviousMonth = () => setMonthStart((current) => addUtcMonths(current, -1));
  const goToNextMonth = () => setMonthStart((current) => addUtcMonths(current, 1));
  const goToCurrentMonth = () => setMonthStart(startOfMonth(todayUtcAnchored()));

  return {
    monthStart,
    days,
    chipsByDay,
    isLoading: isLoadingClasses || isLoadingTasks,
    error: classesError || tasksError,
    goToPreviousMonth,
    goToNextMonth,
    goToCurrentMonth,
  };
}
