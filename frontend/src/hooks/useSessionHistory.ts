import { useCallback } from 'react';
import { getSessionHistory } from '../api/studySessionsService';
import type { StudySession } from '../types/models';
import { useFetch } from './useFetch';

const NO_SESSIONS: StudySession[] = [];

// Ended sessions of the last `days` days. `refreshKey` fetches again when it
// changes (e.g. the active session id, so the list updates on stop). Changing
// `days` or `refreshKey` cancels the previous request. `reload`: to reload
// after editing/deleting.
export function useSessionHistory(days: number, refreshKey?: string | null) {
  const fetcher = useCallback((signal: AbortSignal) => getSessionHistory(days, signal), [days]);
  const { data, isLoading, hasError, reload } = useFetch(fetcher, { refreshKey });

  return { sessions: data ?? NO_SESSIONS, isLoading, error: hasError, reload };
}
