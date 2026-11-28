import { useCallback } from 'react';
import { getWeightBudgets } from '../api/gradeComponentsService';
import { GRADE_DOMAINS } from '../lib/domainEvents';
import { useDomainKey } from './useDomainVersion';
import { useFetch } from './useFetch';

// Weight budget (used / remaining) of all courses in the period.
// Requests again (silently) when a task or grade component changes anywhere:
// create, delete or change the weight, even if the sum stays the same.
export function useWeightBudgets(periodId: string | null | undefined) {
  const refreshKey = useDomainKey(GRADE_DOMAINS);
  const fetcher = useCallback(() => getWeightBudgets(periodId ?? ''), [periodId]);
  const { data } = useFetch(periodId ? fetcher : null, { refreshKey, clearDataOnError: true });

  return periodId ? data : null;
}
