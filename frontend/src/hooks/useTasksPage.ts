import { useCallback } from 'react';
import { useQuickReschedule } from './useQuickReschedule';
import { usePeriodTasks } from './usePeriodTasks';
import { useTaskCatalog } from './useTaskCatalog';
import { useTaskCrud } from './useTaskCrud';
import { useTaskDetail } from './useTaskDetail';
import { useTaskListActions } from './useTaskListActions';
import { useTaskReplan } from './useTaskReplan';
import { useAcademic } from '../context/useAcademic';
import { translateNow } from '../i18n/translate';

// State and actions of the Tasks page: combines the hooks for each concern.
export function useTasksPage() {
  // Always follows the period selected at the top of the page (PeriodSelector).
  // "No program" (isViewingAllPrograms) also falls into the backend 'all':
  // that filter no longer has any periodId restriction, so it already
  // returns the tasks of all programs, not only of the active period.
  const { activePeriod, isViewingAllPeriods, isViewingAllPrograms, isLoading: isAcademicLoading } = useAcademic();
  const periodParam = isViewingAllPeriods || isViewingAllPrograms ? 'all' : activePeriod?.id;

  const catalog = useTaskCatalog();
  const period = usePeriodTasks(periodParam, isAcademicLoading);
  const { tasks, setTasks, isStale, refreshTasks } = period;

  const { rescheduleToTomorrow, reschedulingId } = useQuickReschedule((updatedTask) => {
    setTasks((prev) => prev.map((t) => (t.id === updatedTask.id ? updatedTask : t)));
  });

  const { setSelectedTask, setIsEditing, ...detail } = useTaskDetail(tasks, setTasks, isStale);
  const crud = useTaskCrud({
    setTasks,
    taskTypes: catalog.taskTypes,
    selectedTask: detail.selectedTask,
    setSelectedTask,
    setIsEditing,
    closeDetailModal: detail.closeDetailModal,
  });
  const actions = useTaskListActions({
    tasks,
    setTasks,
    selectedTask: detail.selectedTask,
    setSelectedTask,
  });
  const { replanTasks, replanError, clearReplanError } = useTaskReplan(setTasks, refreshTasks);

  const loadError = catalog.hasError || period.hasError ? translateNow('hook.couldNotLoadTheData') : null;

  // Try again after a loading error.
  const reloadCatalog = catalog.reload;
  const reloadTasks = period.reload;
  const reload = useCallback(() => {
    clearReplanError();
    reloadCatalog();
    reloadTasks();
  }, [clearReplanError, reloadCatalog, reloadTasks]);

  return {
    tasks,
    setTasks,
    replanTasks,
    areas: catalog.areas,
    taskTypes: catalog.taskTypes,
    academicTaskTypes: catalog.academicTaskTypes,
    difficulties: catalog.difficulties,
    priorities: catalog.priorities,
    progressStatuses: catalog.progressStatuses,
    isLoading: period.isLoading || catalog.isLoading,
    // The tasks on screen are from the previous period (the new one is arriving).
    isStale,
    dataPeriod: period.dataPeriod,
    error: replanError ?? loadError,
    reload,
    rescheduleToTomorrow,
    reschedulingId,
    ...detail,
    ...crud,
    ...actions,
  };
}
