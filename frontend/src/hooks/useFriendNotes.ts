import { useCallback, useEffect, useRef, useState } from 'react';
import { getFriendNotesPage, type FriendNotesPage } from '../api/socialNotesService';
import { getHttpStatus } from '../lib/httpError';
import { appendNotesPage } from '../lib/socialLists';

export const FRIEND_NOTES_PAGE_SIZE = 30;
// To search, filter or reorder, everything is needed: pages of the maximum
// the backend accepts (CURSOR_MAX_LIMIT).
export const FRIEND_NOTES_FULL_PAGE_SIZE = 200;
const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;

// Notes of a friend, in cursor pages.
export function useFriendNotes(ownerId: string | undefined) {
  const [data, setData] = useState<FriendNotesPage | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMoreError, setHasMoreError] = useState(false);
  // Each load of the first page opens a new generation: page responses from an
  // old generation (another friend, new attempt) are ignored.
  const generation = useRef(0);
  const busy = useRef(false);
  // A refused cursor only restarts the list once in a row (no loops).
  const restarted = useRef(false);

  const load = useCallback(() => {
    if (!ownerId) return () => {};
    const current = ++generation.current;
    busy.current = false;
    // The notes (and cursor) of a previous load are not reused.
    setData(null);
    setIsLoading(true);
    setIsLoadingMore(false);
    setHasError(false);
    setHasMoreError(false);
    getFriendNotesPage(ownerId, FRIEND_NOTES_PAGE_SIZE)
      .then((page) => {
        if (current === generation.current) setData(page);
      })
      .catch(() => {
        if (current === generation.current) setHasError(true);
      })
      .finally(() => {
        if (current === generation.current) setIsLoading(false);
      });
    return () => {
      generation.current += 1;
    };
  }, [ownerId]);

  useEffect(() => load(), [load]);

  const cursor = data?.nextCursor ?? null;
  const loadMore = useCallback(
    async (limit: number = FRIEND_NOTES_PAGE_SIZE) => {
      if (!ownerId || !cursor || busy.current) return;
      const current = generation.current;
      busy.current = true;
      setIsLoadingMore(true);
      setHasMoreError(false);
      try {
        const page = await getFriendNotesPage(ownerId, limit, cursor);
        if (current !== generation.current) return;
        restarted.current = false;
        setData((previous) => (previous ? appendNotesPage(previous, page) : page));
      } catch (error) {
        if (current !== generation.current) return;
        const status = getHttpStatus(error);
        // Access removed midway: nothing already read stays on screen.
        if (status === HTTP_NOT_FOUND) {
          setData(null);
          setHasError(true);
        } else if (status === HTTP_BAD_REQUEST && !restarted.current) {
          // The cursor note disappeared: restarts from the first page.
          restarted.current = true;
          load();
          return;
        } else {
          setHasMoreError(true);
        }
      }
      if (current === generation.current) {
        busy.current = false;
        setIsLoadingMore(false);
      }
    },
    [ownerId, cursor, load],
  );

  return {
    data,
    isLoading,
    hasError,
    reload: load,
    hasMore: cursor !== null,
    isLoadingMore,
    hasMoreError,
    loadMore,
  };
}
