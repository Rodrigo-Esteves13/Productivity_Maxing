import { useMemo, useState } from 'react';
import { EMPTY_DASHBOARD_FILTERS, type DashboardFiltersState } from '../components/Dashboard/dashboardFilters.types';
import type { DashboardData } from '../context/dashboard-data-context';
import type { PlanModeContextValue } from '../context/plan-mode-context';
import { useAcademic } from '../context/useAcademic';
import { ACADEMIC_TASK_TYPE_KEY } from '../lib/constants';
import { filterDashboardTasks } from '../lib/dashboardTaskFilter';
import { examModeVisibility } from '../lib/examMode';
import { applyPlanToComponents, applyPlanToTasks, buildPlanFill } from '../lib/planScenario';
import { collectTags } from '../lib/taskTags';
import type { TasksTableColumnId } from '../lib/tasksTableColumns';
import { isTaskArchived } from '../utils/taskArchive';
import { sortTasks } from '../utils/taskSorting';
import { useCompleteWithUndo } from './useCompleteWithUndo';
import { useDashboardData } from './useDashboardData';
import { useDashboardWidgetOrder } from './useDashboardWidgetOrder';
import { useDashboardWidgetPrefs } from './useDashboardWidgetPrefs';
import { useExamMode } from './useExamMode';
import { useOnOffSearchParam } from './useOnOffSearchParam';
import { usePeriodGradeComponents } from './usePeriodGradeComponents';
import { usePlanModePref } from './usePlanMode';
import { useQuickReschedule } from './useQuickReschedule';
import { useShowArchivedTasks } from './useShowArchivedTasks';
import { useSingleTaskMode } from './useSingleTaskMode';
import { useTableDensity } from './useTableDensity';
import { useTableSort } from './useTableSort';
import { useTaskSelection } from './useTaskSelection';

// Names of the ?exam= / ?plan= / ?single= parameters (Ctrl+K palette).
const EXAM_MODE_PARAM = 'exam';
const PLAN_MODE_PARAM = 'plan';
const SINGLE_TASK_PARAM = 'single';

// State and derived data of the Dashboard; the page only handles layout.
export function useDashboardPage() {
  const [filters, setFilters] = useState<DashboardFiltersState>(EMPTY_DASHBOARD_FILTERS);
  const tableSort = useTableSort<TasksTableColumnId>();
  const { sort } = tableSort;

  // The Dashboard always follows the period chosen at the top of the page
  // (PeriodSelector): changing period = new fetch. "No program" also falls
  // into the backend 'all', which already returns tasks of all programs.
  const { activeProgram, activePeriod, isViewingAllPeriods, isViewingAllPrograms, isLoading: isAcademicLoading } = useAcademic();
  const periodParam = isViewingAllPeriods || isViewingAllPrograms ? 'all' : activePeriod?.id;

  const data = useDashboardData(periodParam, isAcademicLoading);
  const { tasks, setTasks, areas, academicTaskTypes, dataPeriod } = data;

  const { rescheduleToTomorrow, reschedulingId } = useQuickReschedule((updatedTask) => {
    setTasks((prev) => prev.map((t) => (t.id === updatedTask.id ? updatedTask : t)));
  });

  const widgets = useDashboardWidgetPrefs();
  const widgetOrder = useDashboardWidgetOrder();
  const tableDensity = useTableDensity();
  const { showArchived, toggleShowArchived } = useShowArchivedTasks();
  const { isExamMode, setIsExamMode } = useExamMode();
  const { isSingleTaskMode, setIsSingleTaskMode } = useSingleTaskMode();
  const { isPlanMode, setIsPlanMode } = usePlanModePref();
  useOnOffSearchParam(SINGLE_TASK_PARAM, setIsSingleTaskMode);
  useOnOffSearchParam(PLAN_MODE_PARAM, setIsPlanMode);
  useOnOffSearchParam(EXAM_MODE_PARAM, setIsExamMode);

  // In exam mode the cards are hidden without touching each one's
  // preferences: on leaving the mode everything comes back as it was.
  const cardVisibility = useMemo(
    () => (isExamMode ? examModeVisibility(widgets.visibility) : widgets.visibility),
    [isExamMode, widgets.visibility],
  );

  const academicTasks = useMemo(
    () => tasks.filter((task) => task.type === ACADEMIC_TASK_TYPE_KEY),
    [tasks],
  );

  // Plan mode: the cards see the grades "if everything goes as planned"
  // (targets + medians, see lib/planScenario.ts). The table and actions
  // ALWAYS use the real tasks, so an invented grade is never saved.
  // Outside PlanModeContext, this hook returns the real components.
  const realComponents = usePeriodGradeComponents();
  const planFill = useMemo(() => buildPlanFill(academicTasks, realComponents), [academicTasks, realComponents]);
  const cardTasks = useMemo(
    () => (isPlanMode ? applyPlanToTasks(academicTasks, planFill) : academicTasks),
    [isPlanMode, academicTasks, planFill],
  );
  const planModeValue = useMemo<PlanModeContextValue>(
    () => ({
      isPlanMode,
      planComponents: isPlanMode ? (components) => applyPlanToComponents(components, planFill) : (components) => components,
    }),
    [isPlanMode, planFill],
  );

  const academicAreas = useMemo(() => {
    const areaIdsWithAcademicTasks = new Set(academicTasks.map((task) => task.areaId));
    return areas.filter((area) => areaIdsWithAcademicTasks.has(area.id));
  }, [areas, academicTasks]);

  const gradeScale = activeProgram?.gradeScale ?? '';
  const cardData = useMemo<DashboardData>(
    () => ({ academicTasks: cardTasks, allTasks: tasks, academicAreas, academicTaskTypes, gradeScale }),
    [cardTasks, tasks, academicAreas, academicTaskTypes, gradeScale],
  );

  const allTags = useMemo(() => collectTags(academicTasks), [academicTasks]);

  const archivedCount = useMemo(
    () => academicTasks.filter((task) => isTaskArchived(task)).length,
    [academicTasks],
  );

  // Without a chosen column, sorts by deadline (TBD/Surprise at the end). The
  // server order is the manual one of the Tasks page (drag), which here only
  // shuffled the dates.
  const filteredTasks = useMemo(
    () =>
      sortTasks(
        filterDashboardTasks(academicTasks, filters, { showArchived, isExamMode }),
        sort?.key ?? 'date',
        sort?.direction ?? 'asc',
      ),
    [academicTasks, filters, showArchived, isExamMode, sort],
  );

  // The selection drops when filters or period change: a task that is no
  // longer visible is never deleted or changed.
  const selectionKey = useMemo(() => ({ filters, periodParam }), [filters, periodParam]);
  const selection = useTaskSelection(filteredTasks, setTasks, selectionKey);
  const { completeOne } = useCompleteWithUndo(setTasks);

  // Period, filters and order: when they change, the table goes back to the
  // first block.
  const listResetKey = JSON.stringify([dataPeriod, filters, sort, showArchived, isExamMode]);

  return {
    ...data,
    activeProgram,
    activePeriod,
    isViewingAllPeriods,
    filters,
    setFilters,
    tableSort,
    rescheduleToTomorrow,
    reschedulingId,
    completeOne,
    widgets,
    widgetOrder,
    tableDensity,
    showArchived,
    toggleShowArchived,
    isExamMode,
    setIsExamMode,
    isSingleTaskMode,
    setIsSingleTaskMode,
    isPlanMode,
    setIsPlanMode,
    cardVisibility,
    academicTasks,
    cardTasks,
    planModeValue,
    cardData,
    academicAreas,
    allTags,
    archivedCount,
    filteredTasks,
    selection,
    listResetKey,
  };
}

export type DashboardPageState = ReturnType<typeof useDashboardPage>;
