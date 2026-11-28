import { useCallback } from 'react';
import { getPeriodReportCard } from '../api/academicService';
import type { PeriodReportCard } from '../types/models';
import { useLoadOnce } from './useLoadOnce';

const NO_PERIOD = async (): Promise<PeriodReportCard | null> => null;

// Report card of the chosen period. Without a period (context still loading)
// requests nothing.
export function usePeriodReportCard(periodId: string | null) {
  const fetcher = useCallback(
    () => (periodId ? getPeriodReportCard(periodId) : NO_PERIOD()),
    [periodId],
  );
  const { data, isLoading, error, reload } = useLoadOnce(fetcher);
  // When changing period useLoadOnce keeps the previous report card until the
  // new one arrives: never show it with another period's name.
  const card = data && data.periodId === periodId ? data : null;
  const isPending = periodId !== null && !card && !error;
  return { card, isLoading: isLoading || isPending, error, reload };
}
