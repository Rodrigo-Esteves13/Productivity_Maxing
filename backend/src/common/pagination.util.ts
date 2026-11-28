import { BadRequestException } from '@nestjs/common';
import type { CursorPaginationDto } from './dto/cursor-pagination.dto';

// Default limit when the client asks for the envelope without `limit`.
export const DEFAULT_PAGE_LIMIT = 100;
// Cap of the plain array (client without cursor/paginated): generous so as not
// to change the behavior for those who get the whole list today, but finite.
export const LEGACY_LIST_CAP = 1000;
// Response header that warns that the plain array was cut at the cap.
export const RESULT_TRUNCATED_HEADER = 'x-result-truncated';
// Single message for an unknown, deleted or another user's cursor.
export const INVALID_CURSOR_MESSAGE = 'Invalid cursor';

export interface CursorArgs {
  take: number;
  skip?: number;
  cursor?: { id: string };
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

// Filled by listOrPage in array mode: the controller turns
// `truncated` into the X-Result-Truncated header.
export interface ListMeta {
  truncated?: boolean;
}

export interface ListOptions {
  // true if the id exists INSIDE the user's where (the same where as the list).
  cursorExists: (id: string) => Promise<boolean>;
  meta?: ListMeta;
}

type Pager = Pick<CursorPaginationDto, 'limit' | 'cursor'>;

/**
 * Cursor pagination over Prisma. `find` receives { take, skip, cursor } to
 * spread into findMany; the query orderBy MUST end with `{ id: 'asc' }`
 * (stable tie-break) and the where MUST include the userId (the cursor only
 * positions, never widens access). `cursorExists` validates that the cursor
 * belongs to the request scope: otherwise 400 (unknown cursor, deleted
 * between pages or from another user).
 * Asks for limit+1 rows: if the extra one comes, there is a next page and
 * nextCursor is the id of the last returned row; on the last page it is null.
 */
export async function paginate<T extends { id: string }>(
  find: (args: CursorArgs) => Promise<T[]>,
  page: Pager,
  cursorExists: ListOptions['cursorExists'],
): Promise<Page<T>> {
  const limit = page.limit ?? DEFAULT_PAGE_LIMIT;
  if (page.cursor && !(await cursorExists(page.cursor))) {
    throw new BadRequestException(INVALID_CURSOR_MESSAGE);
  }
  const rows = await find({
    take: limit + 1,
    ...(page.cursor ? { skip: 1, cursor: { id: page.cursor } } : {}),
  });
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  return {
    items,
    nextCursor: hasMore ? items[items.length - 1].id : null,
  };
}

/**
 * Compatibility with the current frontend:
 *  - without `cursor` or `paginated=true` -> plain array (as before), only
 *    with a cap (`limit` or LEGACY_LIST_CAP). Without `limit`, cap+1 rows are
 *    requested to detect truncation: meta.truncated=true when there were more
 *    than the cap;
 *  - with `cursor` or `paginated=true` -> { items, nextCursor }. The client
 *    asks for the 1st page with paginated=true to get the first nextCursor and
 *    the following ones with cursor=<nextCursor>.
 */
export async function listOrPage<T extends { id: string }>(
  find: (args: CursorArgs) => Promise<T[]>,
  query: CursorPaginationDto,
  opts: ListOptions,
): Promise<T[] | Page<T>> {
  if (query.cursor || query.paginated) {
    return paginate(find, query, opts.cursorExists);
  }
  if (query.limit) return find({ take: query.limit });
  const rows = await find({ take: LEGACY_LIST_CAP + 1 });
  if (rows.length <= LEGACY_LIST_CAP) return rows;
  if (opts.meta) opts.meta.truncated = true;
  return rows.slice(0, LEGACY_LIST_CAP);
}
