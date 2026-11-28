import { useCallback, useEffect, useRef, useState } from 'react';
import { getAppeals, resolveAppeal } from '../api/accountStatusService';
import type { Feedback } from '../components/UI/FeedbackBanner';
import type { AppealAdmin, AppealResolution, PaginatedAppeals } from '../types/models';
import { getHttpStatus, HTTP_CONFLICT } from '../lib/httpError';
import { translateNow } from '../i18n/translate';

export type AppealsView = 'pending' | 'history';

const PAGE_SIZE = 10;
const FEEDBACK_MS = 4000;

// Keys (not texts): translated at display time, in the current language.
const RESOLVED_MESSAGE_KEY: Record<AppealResolution, string> = {
  APPROVED: 'hook.appealApproved',
  DENIED: 'hook.appealDenied',
};

function insertAt<T>(list: T[], item: T, index: number): T[] {
  const copy = [...list];
  copy.splice(Math.min(index, copy.length), 0, item);
  return copy;
}

export function useAppealsPage() {
  const [appeals, setAppeals] = useState<AppealAdmin[]>([]);
  const [total, setTotal] = useState(0);
  const [skip, setSkip] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  // 'history' requests status=all: pending and already decided, for reference only.
  const [view, setView] = useState<AppealsView>('pending');
  const viewRef = useRef<AppealsView>('pending');

  // Mirrors of the state to read the current value inside async callbacks
  // without recreating them (and without using stale values from a previous
  // render).
  const appealsRef = useRef(appeals);
  const skipRef = useRef(skip);
  appealsRef.current = appeals;
  skipRef.current = skip;

  // Ids the person has already resolved (request in progress or done).
  // EVERY server response goes through this filter. Before, a refetch
  // arriving in the middle of another resolution brought back an already
  // removed row, and the Approve/Deny buttons reappeared until the next
  // refetch (~1s later). On failure the id leaves this set and the row
  // comes back.
  const hiddenIdsRef = useRef(new Set<string>());
  const inFlightIdsRef = useRef(new Set<string>());
  // Only the response of the MOST RECENT request can write to state.
  const requestSeqRef = useRef(0);

  const applyPage = useCallback((data: PaginatedAppeals) => {
    // The history shows everything, including what you have just resolved.
    const hidden = viewRef.current === 'history' ? new Set<string>() : hiddenIdsRef.current;
    const visible = data.appeals.filter((appeal) => !hidden.has(appeal.id));
    setAppeals(visible);
    // The server still counts the ones in progress; we no longer show them.
    setTotal(Math.max(0, data.total - (data.appeals.length - visible.length)));
    setSkip(data.skip);
  }, []);

  const load = useCallback(
    async (skipTo: number, silent: boolean) => {
      const seq = ++requestSeqRef.current;
      try {
        if (!silent) {
          setIsLoading(true);
          setError('');
        }
        const data = await getAppeals({ status: viewRef.current === 'history' ? 'all' : 'pending', skip: skipTo, take: PAGE_SIZE });
        if (seq === requestSeqRef.current) applyPage(data);
      } catch {
        // A silent refetch that fails keeps what is already on screen.
        if (!silent && seq === requestSeqRef.current) setError(translateNow('hook.errorLoadingAppeals'));
      } finally {
        if (!silent) setIsLoading(false);
      }
    },
    [applyPage],
  );

  useEffect(() => {
    void load(0, false);
  }, [load]);

  // Clears itself so an "Appeal approved." does not stay forever.
  useEffect(() => {
    if (!feedback) return;
    const timeout = setTimeout(() => setFeedback(null), FEEDBACK_MS);
    return () => clearTimeout(timeout);
  }, [feedback]);

  const changeView = (next: AppealsView) => {
    if (next === viewRef.current) return;
    viewRef.current = next;
    setView(next);
    setAppeals([]);
    setTotal(0);
    setSkip(0);
    void load(0, false);
  };

  const retry = () => void load(skipRef.current, false);

  const goToNextPage = () => {
    if (skip + PAGE_SIZE >= total) return;
    void load(skip + PAGE_SIZE, false);
  };

  const goToPrevPage = () => {
    if (skip === 0) return;
    void load(Math.max(0, skip - PAGE_SIZE), false);
  };

  const handleResolve = useCallback(
    async (id: string, resolution: AppealResolution, resolutionNote?: string) => {
      const index = appealsRef.current.findIndex((appeal) => appeal.id === id);
      // Already removed or already in progress (double click): nothing to do.
      if (index === -1 || inFlightIdsRef.current.has(id)) return;

      const removed = appealsRef.current[index];
      const remainingOnPage = appealsRef.current.length - 1;
      inFlightIdsRef.current.add(id);
      hiddenIdsRef.current.add(id);

      // Optimistic removal: the row leaves in the same render as the click,
      // without waiting for the server.
      setFeedback(null);
      setAppeals((prev) => prev.filter((appeal) => appeal.id !== id));
      setTotal((prev) => Math.max(0, prev - 1));

      try {
        await resolveAppeal(id, resolution, resolutionNote);
        setFeedback({ type: 'success', message: translateNow(RESOLVED_MESSAGE_KEY[resolution]) });
      } catch (caught) {
        if (getHttpStatus(caught) !== HTTP_CONFLICT) {
          // Really failed: the row goes back to where it was, only that row.
          hiddenIdsRef.current.delete(id);
          setAppeals((prev) =>
            prev.some((appeal) => appeal.id === id) ? prev : insertAt(prev, removed, index),
          );
          setTotal((prev) => prev + 1);
          setFeedback({ type: 'error', message: translateNow('hook.couldNotResolveThisAppealPlease') });
          return;
        }
        // 409: someone else already resolved it. Stays hidden.
        setFeedback({ type: 'error', message: translateNow('hook.thisAppealWasAlreadyResolvedBy') });
      } finally {
        inFlightIdsRef.current.delete(id);
      }

      // The page may have ended up with fewer than PAGE_SIZE items while there
      // are more on the next one (or empty, if it was the last): reconciles in
      // the background, without flashing the page.
      const currentSkip = skipRef.current;
      const skipTo =
        remainingOnPage === 0 && currentSkip > 0 ? Math.max(0, currentSkip - PAGE_SIZE) : currentSkip;
      void load(skipTo, true);
    },
    [load],
  );

  return {
    appeals,
    total,
    skip,
    pageSize: PAGE_SIZE,
    isLoading,
    error,
    feedback,
    view,
    changeView,
    retry,
    goToNextPage,
    goToPrevPage,
    handleResolve,
  };
}
