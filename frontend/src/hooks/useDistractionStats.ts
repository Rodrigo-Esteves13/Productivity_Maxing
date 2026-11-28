import { getDistractionStats } from '../api/studySessionsService';
import { translateNow } from '../i18n/translate';
import { useFetch } from './useFetch';

const fetchStats = (signal: AbortSignal) => getDistractionStats(undefined, signal);

// `refreshKey`: when it changes (the active session ended), requests again,
// so the just saved session is counted. The refetch is silent: the card
// keeps its data.
export function useDistractionStats(refreshKey?: string | null) {
  const { data, isLoading, hasError } = useFetch(fetchStats, { refreshKey, clearErrorOnStart: true });

  return { stats: data, isLoading, error: hasError ? translateNow('distractionStats.error') : '' };
}
