import { useCallback, useEffect, useRef, useState } from 'react';
import { isRequestCanceled } from '../lib/abortable';

export type Fetcher<T> = (signal: AbortSignal) => Promise<T>;

export interface UseFetchOptions {
  // When it changes, requests again (e.g. the id of the active study session).
  refreshKey?: string | number | null;
  // Clears the previous error as soon as a new request starts.
  clearErrorOnStart?: boolean;
  // A failed request erases the data instead of keeping the previous one.
  clearDataOnError?: boolean;
  // With a null fetcher forgets what it had, instead of keeping it.
  resetWhenDisabled?: boolean;
}

interface FetchState<T> {
  data: T | null;
  isLoading: boolean;
  hasError: boolean;
}

const INITIAL_STATE = { data: null, isLoading: true, hasError: false };

// Common fetch (F-19, F-28):
// - requests on mount and when `fetcher`, `refreshKey` or `reload()` change.
//   It is not "only once" nor does it share the result between instances.
// - `fetcher` must be stable (module function or useCallback); null means
//   "there is nothing to request".
// - only the first request shows isLoading; the following ones are silent.
// - a new request, or unmounting, cancels the previous one (AbortSignal) and
//   its response is ignored, even if the fetcher does not use the signal.
// - `reload()` is stable and resolves when the request finishes.
export function useFetch<T>(fetcher: Fetcher<T> | null, options: UseFetchOptions = {}) {
  const { refreshKey, clearErrorOnStart = false, clearDataOnError = false, resetWhenDisabled = false } = options;
  const [state, setState] = useState<FetchState<T>>(INITIAL_STATE);
  const controllerRef = useRef<AbortController | null>(null);
  // Stays null after unmounting, so a late reload() does not request anything.
  const runRef = useRef<(() => Promise<void>) | null>(null);

  const run = useCallback(async () => {
    controllerRef.current?.abort();
    if (!fetcher) {
      if (resetWhenDisabled) setState(INITIAL_STATE);
      return;
    }
    const controller = new AbortController();
    controllerRef.current = controller;
    if (clearErrorOnStart) setState((prev) => (prev.hasError ? { ...prev, hasError: false } : prev));
    try {
      const data = await fetcher(controller.signal);
      if (!controller.signal.aborted) setState({ data, isLoading: false, hasError: false });
    } catch (error) {
      if (controller.signal.aborted || isRequestCanceled(error)) return;
      setState((prev) => ({ data: clearDataOnError ? null : prev.data, isLoading: false, hasError: true }));
    }
  }, [fetcher, clearErrorOnStart, clearDataOnError, resetWhenDisabled]);

  useEffect(() => {
    runRef.current = run;
    void run();
    return () => {
      runRef.current = null;
      controllerRef.current?.abort();
    };
  }, [run, refreshKey]);

  const reload = useCallback(() => runRef.current?.() ?? Promise.resolve(), []);

  return { ...state, reload };
}
