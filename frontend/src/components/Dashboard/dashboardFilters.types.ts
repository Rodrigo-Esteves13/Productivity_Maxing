export interface DashboardFiltersState {
  search: string;
  areaId: string;
  academicType: string;
  difficulty: string;
  progressStatus: string;
  dateStatus: string;
  // Effort (Effort enum or 'NONE') and readiness (ready/locked/dateTbd).
  effort: string;
  readiness: string;
  // Tag ('' = all).
  tag: string;
}

export const EMPTY_DASHBOARD_FILTERS: DashboardFiltersState = {
  search: '',
  areaId: '',
  academicType: '',
  difficulty: '',
  progressStatus: '',
  dateStatus: '',
  effort: '',
  readiness: '',
  tag: '',
};
