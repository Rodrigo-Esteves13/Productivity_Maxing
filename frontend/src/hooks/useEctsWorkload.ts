import { useCallback, useEffect, useState } from 'react';
import { getEctsWorkload } from '../api/scheduleService';
import { useAcademic } from '../context/useAcademic';
import { isRequestCanceled } from '../lib/abortable';
import type { EctsWorkload } from '../types/models';
import { useActivePeriodRange } from './useActivePeriodRange';
import { useStudyDataKey } from './useSessionEndKey';

interface EctsWorkloadState {
  data: EctsWorkload | null;
  isLoading: boolean;
  hasError: boolean;
}

interface KeyedState extends EctsWorkloadState {
  // Request this state answers; state from another request is ignored.
  key: string;
}

const LOADING_STATE: EctsWorkloadState = { data: null, isLoading: true, hasError: false };

// Real hours (classes + study) per course in the active period. retry
// requests again. When the period/range changes the old state is never
// returned: it goes back to "loading". A study session ended, created,
// fixed or deleted redoes the request silently (the shown data stays until
// the response arrives, or if it fails).
export function useEctsWorkload(): EctsWorkloadState & { retry: () => void } {
  const { from, to } = useActivePeriodRange();
  const { activePeriod } = useAcademic();
  const periodId = activePeriod?.id;
  const key = `${from}|${to}|${periodId ?? ''}`;
  const [reloadKey, setReloadKey] = useState(0);
  const dataKey = useStudyDataKey();
  const [state, setState] = useState<KeyedState>({ ...LOADING_STATE, key });

  useEffect(() => {
    const controller = new AbortController();
    getEctsWorkload(from, to, periodId, controller.signal)
      .then((data) => setState({ key, data, isLoading: false, hasError: false }))
      .catch((caught: unknown) => {
        if (isRequestCanceled(caught)) return;
        setState((prev) =>
          prev.key === key && prev.data
            ? { ...prev, isLoading: false, hasError: false }
            : { key, data: null, isLoading: false, hasError: true },
        );
      });
    return () => controller.abort();
  }, [from, to, periodId, key, reloadKey, dataKey]);

  const retry = useCallback(() => {
    setState((prev) => ({ ...prev, isLoading: true, hasError: false }));
    setReloadKey((n) => n + 1);
  }, []);

  if (state.key !== key) return { ...LOADING_STATE, retry };
  const { data, isLoading, hasError } = state;
  return { data, isLoading, hasError, retry };
}
