import { useCallback } from 'react';
import { useFetch, type Fetcher } from './useFetch';

// Like useLoadOnce, but the fetcher receives an AbortSignal: on unmount or
// on requesting again, the previous request is cancelled.
export function useLoadAbortable<T>(fetcher: Fetcher<T>, refreshKey?: string | null) {
  const { data, isLoading, hasError, reload } = useFetch(fetcher, { refreshKey });
  return { data, isLoading, error: hasError, reload };
}

// Fetches a resource on mount and returns {data, isLoading, error, reload}.
// Despite the name, it requests again when `fetcher` or `refreshKey` change
// (see the full semantics in useFetch) and each instance makes its own
// request.
// `fetcher` must be a stable function (defined outside the component or
// useCallback). `reload` fetches again without going back to the "loading"
// state, so the content does not flash; an error keeps the previous data.
// `refreshKey` (optional): when it changes, fetches again (e.g. the id of
// the active study session, so the streak updates when a session ends).
// The fetcher is called without arguments: the services in api/ have
// optional parameters that must not receive the signal by mistake.
export function useLoadOnce<T>(fetcher: () => Promise<T>, refreshKey?: string | null) {
  const withoutSignal = useCallback(() => fetcher(), [fetcher]);
  return useLoadAbortable(withoutSignal, refreshKey);
}
