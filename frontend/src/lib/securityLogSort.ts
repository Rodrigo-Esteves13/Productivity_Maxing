import type { SortDirection } from './sortDirection';

// Order requested from the server (GET /admin/security-logs?sortBy&sortDir). The
// keys must follow the backend SECURITY_LOG_SORT_FIELDS.
export type SecurityLogSortKey = 'createdAt' | 'ip' | 'method' | 'path' | 'user';

export interface SecurityLogSort {
  key: SecurityLogSortKey;
  direction: SortDirection;
}

export const DEFAULT_SECURITY_LOG_SORT: SecurityLogSort = { key: 'createdAt', direction: 'desc' };

// Clicking the active column reverses it; another column starts ascending
// (the date starts descending: most recent first).
export function nextSecurityLogSort(current: SecurityLogSort, key: SecurityLogSortKey): SecurityLogSort {
  if (current.key === key) return { key, direction: current.direction === 'asc' ? 'desc' : 'asc' };
  return { key, direction: key === 'createdAt' ? 'desc' : 'asc' };
}
