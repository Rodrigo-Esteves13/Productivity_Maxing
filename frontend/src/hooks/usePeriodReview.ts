import { useCallback, useMemo } from 'react';
import { getUserTasks } from '../api/tasksService';
import { getSessionHistory } from '../api/studySessionsService';
import { buildPeriodReview, historyDaysForPeriod } from '../lib/periodReview';
import type { PeriodReportCard, StudySession, Task } from '../types/models';
import { useLoadOnce } from './useLoadOnce';

interface ReviewSource {
  periodId: string | null;
  tasks: Task[];
  sessions: StudySession[];
}

const NO_SOURCE: ReviewSource = { periodId: null, tasks: [], sessions: [] };

// Tasks and study sessions of the chosen period, aggregated into review cards.
export function usePeriodReview(periodId: string | null, card: PeriodReportCard | null) {
  const startDate = card?.startDate ?? null;
  const fetcher = useCallback(async (): Promise<ReviewSource> => {
    // Without the report card it is not yet known since when to request sessions.
    if (!periodId || !startDate) return NO_SOURCE;
    const [tasks, sessions] = await Promise.all([
      getUserTasks(periodId),
      getSessionHistory(historyDaysForPeriod(startDate)),
    ]);
    return { periodId, tasks, sessions };
  }, [periodId, startDate]);
  const { data, isLoading, error } = useLoadOnce(fetcher);
  // Data of another period (the previous one, while the new one arrives) does
  // not count.
  const isPending = periodId !== null && data?.periodId !== periodId && !error;
  const cards = useMemo(
    () =>
      buildPeriodReview({
        card,
        tasks: data?.tasks ?? [],
        sessions: data?.sessions ?? [],
        startDate,
        endDate: card?.endDate ?? null,
      }),
    [card, data, startDate],
  );
  return { cards, isLoading: isLoading || isPending, error };
}
