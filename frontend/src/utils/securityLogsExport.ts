import type { SecurityLogsQuery } from '../api/securityLogsService';
import type { PaginatedSecurityLogs, SecurityLog } from '../types/models';

// Maximum the server accepts per request (PaginationDto).
export const SECURITY_LOGS_EXPORT_PAGE_SIZE = 100;
// CSV cap: 50 requests, below the global limit of 100 per minute.
export const SECURITY_LOGS_EXPORT_MAX_ROWS = 5000;

export interface SecurityLogsExport {
  logs: SecurityLog[];
  // Total on the server with these filters.
  total: number;
  isCapped: boolean;
}

// All pages matching the requested filters and order, up to the
// cap. New rows between requests push the others: duplicates are removed by id.
export async function fetchSecurityLogsForExport(
  fetchPage: (query: SecurityLogsQuery) => Promise<PaginatedSecurityLogs>,
  query: SecurityLogsQuery,
): Promise<SecurityLogsExport> {
  const byId = new Map<string, SecurityLog>();
  let total = 0;
  for (let skip = 0; skip < SECURITY_LOGS_EXPORT_MAX_ROWS; skip += SECURITY_LOGS_EXPORT_PAGE_SIZE) {
    const page = await fetchPage({ ...query, skip, take: SECURITY_LOGS_EXPORT_PAGE_SIZE });
    total = page.total;
    for (const log of page.logs) byId.set(log.id, log);
    if (page.logs.length < SECURITY_LOGS_EXPORT_PAGE_SIZE || skip + page.logs.length >= total) break;
  }
  return {
    logs: [...byId.values()].slice(0, SECURITY_LOGS_EXPORT_MAX_ROWS),
    total,
    isCapped: total > SECURITY_LOGS_EXPORT_MAX_ROWS,
  };
}
