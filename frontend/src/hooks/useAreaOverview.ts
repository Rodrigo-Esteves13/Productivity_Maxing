import { useEffect, useMemo, useRef, useState } from 'react';
import { getAreaTeachers } from '../api/areaTeachersService';
import { getCourseRiskOverview } from '../api/courseRiskService';
import { getUserTasks } from '../api/tasksService';
import { useAcademic } from '../context/useAcademic';
import { isRequestCanceled } from '../lib/abortable';
import { buildAreaOverview, type AreaOverviewItem } from '../lib/areaOverview';
import { AREA_OVERVIEW_DOMAINS } from '../lib/domainEvents';
import { useDomainKey } from './useDomainVersion';
import type { AreaTeacherNote, CourseRiskOverview, Task } from '../types/models';

export type { AreaOverviewItem };

// Optional per-course summary for the Areas page: one request per source
// (period tasks, risk, teachers), without per-area requests. Any failure
// becomes `failed` and the source stays empty; the page works without it.
export function useAreaOverview(): {
  byAreaId: Map<string, AreaOverviewItem>;
  isLoading: boolean;
  failed: boolean;
} {
  const { activePeriod, isViewingAllPeriods, isViewingAllPrograms, isLoading: isAcademicLoading } = useAcademic();
  const viewingAll = isViewingAllPeriods || isViewingAllPrograms;
  const periodParam = viewingAll ? 'all' : activePeriod?.id;
  const riskPeriodId = viewingAll ? undefined : activePeriod?.id;

  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [risk, setRisk] = useState<CourseRiskOverview | null>(null);
  const [teachers, setTeachers] = useState<AreaTeacherNote[] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  // Changing the teacher in the modal, entering a grade or touching tasks
  // (here or on another page) redoes the summary silently: correct badge and
  // filter.
  const dataKey = useDomainKey(AREA_OVERVIEW_DOMAINS);
  // Period whose summary is on screen: only shows "loading" if it changes.
  const loadedForRef = useRef<string | null>(null);

  useEffect(() => {
    if (isAcademicLoading) return;
    const controller = new AbortController();
    let anyFailed = false;
    const swallow = <T,>(request: Promise<T>): Promise<T | null> =>
      request.catch((caught: unknown) => {
        if (!isRequestCanceled(caught)) anyFailed = true;
        return null;
      });
    const loadKey = `${periodParam ?? ''}|${riskPeriodId ?? ''}`;
    if (loadedForRef.current !== loadKey) setIsLoading(true);
    void Promise.all([
      swallow(getUserTasks(periodParam, controller.signal)),
      swallow(getCourseRiskOverview({ periodId: riskPeriodId }, controller.signal)),
      swallow(getAreaTeachers()),
    ]).then(([taskRows, riskData, teacherRows]) => {
      if (controller.signal.aborted) return;
      loadedForRef.current = loadKey;
      setTasks(taskRows);
      setRisk(riskData);
      setTeachers(teacherRows);
      setFailed(anyFailed);
      setIsLoading(false);
    });
    return () => controller.abort();
  }, [isAcademicLoading, periodParam, riskPeriodId, dataKey]);

  const byAreaId = useMemo(() => buildAreaOverview(tasks, risk, teachers), [tasks, risk, teachers]);
  return { byAreaId, isLoading, failed };
}
