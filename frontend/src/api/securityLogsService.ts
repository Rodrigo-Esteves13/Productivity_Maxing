// src/api/securityLogsService.ts
import api from './client';
import type { PaginatedSecurityLogs, SecurityLogsStats } from '../types/models';
import type { SecurityLogSortKey } from '../lib/securityLogSort';
import type { SortDirection } from '../lib/sortDirection';

export interface SecurityLogsQuery {
  skip?: number;
  take?: number;
  ip?: string;
  path?: string;
  window?: '1h' | '24h' | '7d';
  sortBy?: SecurityLogSortKey;
  sortDir?: SortDirection;
}

// ADMIN endpoints (all require the ADMIN role in the backend, see
// security-logs.controller.ts).

export const getSecurityLogs = async (
  query: SecurityLogsQuery = {},
): Promise<PaginatedSecurityLogs> => {
  const response = await api.get<PaginatedSecurityLogs>('/admin/security-logs', {
    params: query,
  });
  return response.data;
};

export const getSecurityLogsStats = async (): Promise<SecurityLogsStats> => {
  const response = await api.get<SecurityLogsStats>('/admin/security-logs/stats');
  return response.data;
};

// olderThanDays omitted -> deletes ALL logs. Used by the "Clear
// all" / "Clear old logs" button on the admin page.
export const purgeSecurityLogs = async (
  olderThanDays?: number,
): Promise<{ deleted: number }> => {
  const response = await api.delete<{ deleted: number }>('/admin/security-logs', {
    params: olderThanDays ? { olderThanDays } : undefined,
  });
  return response.data;
};
