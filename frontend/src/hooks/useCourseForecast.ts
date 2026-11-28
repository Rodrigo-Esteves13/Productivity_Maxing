import { getCourseForecast } from '../api/studyPlanService';
import { FORECAST_DOMAINS } from '../lib/domainEvents';
import { useLoadOnce } from './useLoadOnce';
import { useStudyDataKey } from './useSessionEndKey';

export function useCourseForecast() {
  // Tasks, grades or sessions changed on another card: reads again silently.
  const refreshKey = useStudyDataKey(FORECAST_DOMAINS);
  const { data, isLoading, error } = useLoadOnce(getCourseForecast, refreshKey);
  return { courses: data ?? [], isLoading, error };
}
