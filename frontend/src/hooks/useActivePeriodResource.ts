import { useCallback, useEffect, useRef, useState } from 'react';
import { isRequestCanceled } from '../lib/abortable';
import { useAcademic } from '../context/useAcademic';
import type { DataDomain } from '../lib/domainEvents';
import { useDomainKey } from './useDomainVersion';

interface ActivePeriodOptions {
  // Domains that, when changed elsewhere in the app, redo the request silently.
  // Module constant.
  domains: readonly DataDomain[];
  // Fetcher parameters besides the period: if they change, shows "loading".
  variant?: string;
}

// Resource of the active period (all of them in the aggregated view,
// periodId undefined) that reloads when it changes (F-27). An error
// returns hasError and retry. Without program or period (academic loading
// already finished) there is nothing to request: returns needsPeriod, its
// own empty state (data null without error). `fetcher` must be stable.
export function useActivePeriodResource<T>(
  fetcher: (periodId: string | undefined, signal: AbortSignal) => Promise<T>,
  { domains, variant = '' }: ActivePeriodOptions,
) {
  const { activePeriod, isViewingAllPeriods, isViewingAllPrograms, isLoading: isAcademicLoading } = useAcademic();
  const periodId = isViewingAllPeriods || isViewingAllPrograms ? undefined : activePeriod?.id;
  const needsPeriod = !isAcademicLoading && !isViewingAllPeriods && !isViewingAllPrograms && !activePeriod;
  const isWaitingForPeriod = isAcademicLoading || needsPeriod;
  const [data, setData] = useState<T | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const dataKey = useDomainKey(domains);
  // Request whose data is on screen: only shows "loading" if it changes.
  const loadedForRef = useRef<string | null>(null);

  useEffect(() => {
    if (needsPeriod) {
      loadedForRef.current = null;
      setData(null);
      setHasError(false);
      setIsLoading(false);
      return;
    }
    if (isWaitingForPeriod) return;
    const controller = new AbortController();
    const loadKey = `${variant}|${periodId ?? ''}`;
    if (loadedForRef.current !== loadKey) setIsLoading(true);
    fetcher(periodId, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        loadedForRef.current = loadKey;
        setData(result);
        setHasError(false);
        setIsLoading(false);
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted || isRequestCanceled(caught)) return;
        setHasError(true);
        setIsLoading(false);
      });
    return () => controller.abort();
  }, [fetcher, variant, periodId, isWaitingForPeriod, needsPeriod, attempt, dataKey]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { data, isLoading, hasError, needsPeriod, retry };
}
