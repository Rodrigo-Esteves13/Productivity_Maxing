import axios from 'axios';
import api from './client';

// Page size requested from the backend (maximum accepted by the DTO) and safety
// cap of pages: 100 x 200 = 20000 items, against a nextCursor that
// never reaches null.
export const PAGE_LIMIT = 200;
export const MAX_PAGES = 100;

interface PageEnvelope<T> {
  items: T[];
  nextCursor: string | null;
}

const HTTP_BAD_REQUEST = 400;

/**
 * Reads a whole list following the backend cursor pages
 * (?paginated=true&limit=200&cursor=) and returns the same array the endpoint
 * in array mode returned, without the silent cut of the 1000 cap.
 * An invalid cursor (400, e.g. row deleted between pages) restarts the
 * read from the 1st page only once; any other error propagates.
 * A row that changed position between pages (e.g. reordered in another tab)
 * may come in two pages: only the first is kept (repeated ids broke React
 * keys).
 */
export async function fetchAllPages<T extends { id: string }>(
  path: string,
  params: Record<string, unknown> = {},
  signal?: AbortSignal,
): Promise<T[]> {
  let restarted = false;
  let items: T[] = [];
  let seen = new Set<string>();
  let cursor: string | null = null;

  for (let pageCount = 0; pageCount < MAX_PAGES; pageCount += 1) {
    try {
      const response: { data: PageEnvelope<T> } = await api.get<PageEnvelope<T>>(path, {
        params: {
          ...params,
          paginated: true,
          limit: PAGE_LIMIT,
          ...(cursor ? { cursor } : {}),
        },
        signal,
      });
      for (const item of response.data.items) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        items.push(item);
      }
      cursor = response.data.nextCursor;
      if (!cursor) return items;
    } catch (error) {
      const invalidCursor =
        cursor !== null &&
        !restarted &&
        axios.isAxiosError(error) &&
        error.response?.status === HTTP_BAD_REQUEST;
      if (!invalidCursor) throw error;
      restarted = true;
      items = [];
      seen = new Set<string>();
      cursor = null;
      pageCount = -1;
    }
  }
  return items;
}
