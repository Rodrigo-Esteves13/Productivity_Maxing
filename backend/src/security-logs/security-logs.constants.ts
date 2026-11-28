// Maximum number of days accepted when purging logs (10 years).
export const SECURITY_LOGS_PURGE_MAX_DAYS = 3650;

// Columns GET /admin/security-logs accepts for sorting (closed list).
export const SECURITY_LOG_SORT_FIELDS = [
  'createdAt',
  'ip',
  'method',
  'path',
  'user',
] as const;
export type SecurityLogSortField = (typeof SECURITY_LOG_SORT_FIELDS)[number];
export const SECURITY_LOG_SORT_DIRECTIONS = ['asc', 'desc'] as const;
export type SecurityLogSortDirection =
  (typeof SECURITY_LOG_SORT_DIRECTIONS)[number];
