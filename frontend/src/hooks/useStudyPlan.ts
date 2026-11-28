import { useCallback, useEffect, useRef, useState } from 'react';
import { getStudyPlan, updateStudyPlanSettings } from '../api/studyPlanService';
import type { StudyPlanResult } from '../types/models';
import { isRequestCanceled } from '../lib/abortable';
import { translateNow } from '../i18n/translate';
import { PLAN_DOMAINS } from '../lib/domainEvents';
import { useStudyDataKey } from './useSessionEndKey';

// `externalKey` (optional): when it changes, redoes the plan silently (e.g.
// timetable imported or class cancelled on the Schedule page).
export function useStudyPlan(days = 7, externalKey = 0) {
  const [plan, setPlan] = useState<StudyPlanResult | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  // After the first plan, refetches are silent (the card does not go back to the
  // skeleton when a task or session changes elsewhere).
  const hasPlanRef = useRef(false);
  // Tasks or sessions changed in another card (or session ended): new plan.
  const refreshKey = useStudyDataKey(PLAN_DOMAINS);

  const fetchPlan = useCallback(
    async (signal?: AbortSignal) => {
      try {
        if (!hasPlanRef.current) setIsLoading(true);
        setError('');
        setPlan(await getStudyPlan(days, signal));
        hasPlanRef.current = true;
        setIsLoading(false);
      } catch (caught) {
        if (isRequestCanceled(caught)) return;
        setError(translateNow('hook.couldNotGenerateTheStudyPlan'));
        setIsLoading(false);
      }
    },
    [days],
  );

  useEffect(() => {
    const controller = new AbortController();
    void fetchPlan(controller.signal);
    return () => controller.abort();
  }, [fetchPlan, refreshKey, externalKey]);

  const setDailyLimit = useCallback(
    async (minutes: number) => {
      try {
        await updateStudyPlanSettings(minutes);
        await fetchPlan();
      } catch {
        setError(translateNow('hook.couldNotSaveTheDailyLimit'));
      }
    },
    [fetchPlan],
  );

  const refetch = useCallback(() => fetchPlan(), [fetchPlan]);

  return { plan, isLoading, error, refetch, setDailyLimit };
}
