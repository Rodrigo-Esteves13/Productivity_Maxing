import { useCallback } from 'react';
import { getCourseRiskOverview } from '../api/courseRiskService';
import { GRADE_DOMAINS } from '../lib/domainEvents';
import { useActivePeriodResource } from './useActivePeriodResource';

// Loads the risk summary of the active period (see useActivePeriodResource).
// Completing a task, entering a grade or changing a weight on another card
// redoes the risk silently (the card keeps what it had while requesting).
export function useCourseRiskOverview(absenceLimitPct?: number) {
  const fetcher = useCallback(
    (periodId: string | undefined, signal: AbortSignal) =>
      getCourseRiskOverview({ absenceLimitPct, periodId }, signal),
    [absenceLimitPct],
  );
  const { data, ...state } = useActivePeriodResource(fetcher, {
    domains: GRADE_DOMAINS,
    variant: String(absenceLimitPct ?? ''),
  });

  return { overview: data, ...state };
}
