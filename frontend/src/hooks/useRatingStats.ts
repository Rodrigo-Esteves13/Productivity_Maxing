import { getRatingStats } from '../api/areaRatingsService';
import { RATING_DOMAINS } from '../lib/domainEvents';
import { useActivePeriodResource } from './useActivePeriodResource';

const fetchStats = (periodId: string | undefined, signal: AbortSignal) => getRatingStats(periodId, signal);

// Statistics of the active period ratings (see useActivePeriodResource).
// A rating saved on another card redoes the averages silently.
export function useRatingStats() {
  const { data, isLoading, hasError, retry } = useActivePeriodResource(fetchStats, { domains: RATING_DOMAINS });

  return { stats: data, isLoading, hasError, retry };
}
