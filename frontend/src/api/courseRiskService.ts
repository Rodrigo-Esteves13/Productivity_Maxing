import api from './client';
import type { CourseRiskOverview } from '../types/models';

export interface CourseRiskParams {
  absenceLimitPct?: number;
  // Only this period (must be the user's). Without it, all non-archived ones.
  periodId?: string;
}

// All courses in scope (also those without enough data) plus the summary.
// Both parameters are optional.
export async function getCourseRiskOverview(
  params: CourseRiskParams = {},
  signal?: AbortSignal,
): Promise<CourseRiskOverview> {
  const response = await api.get<CourseRiskOverview>('/course-risk/overview', {
    params: { absenceLimitPct: params.absenceLimitPct, periodId: params.periodId },
    signal,
  });
  return response.data;
}
