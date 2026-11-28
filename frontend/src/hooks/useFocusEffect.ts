import { getFocusEffect } from '../api/studyPlanService';
import { FORECAST_DOMAINS } from '../lib/domainEvents';
import { useLoadOnce } from './useLoadOnce';
import { useStudyDataKey } from './useSessionEndKey';

export function useFocusEffect() {
  // Tasks, grades or sessions changed on another card: reads again silently.
  const refreshKey = useStudyDataKey(FORECAST_DOMAINS);
  const { data, isLoading, error } = useLoadOnce(getFocusEffect, refreshKey);
  return { focusEffect: data, isLoading, error };
}
