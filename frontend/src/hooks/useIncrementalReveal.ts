import { useCallback, useState } from 'react';

interface UseIncrementalRevealReturn {
  visibleCount: number;
  hasMore: boolean;
  canCollapse: boolean;
  showMore: () => void;
  collapse: () => void;
}

interface RevealState {
  key: string | number | undefined;
  count: number;
}

// Shows a large list in chunks ("Show more") instead of dumping it all on
// screen. `resetKey` goes back to the first block when it changes (e.g. the
// chosen day range). The reset is derived during render (without useEffect)
// so there is no extra render with the wrong list.
export function useIncrementalReveal(
  total: number,
  pageSize: number,
  resetKey?: string | number,
  // Rows that must be visible (e.g. up to the chosen row). What has already
  // been revealed by this stays when the minimum goes back down.
  minVisible = 0,
): UseIncrementalRevealReturn {
  const [state, setState] = useState<RevealState>({ key: resetKey, count: pageSize });
  const storedCount = state.key === resetKey ? state.count : pageSize;
  const visibleCount = Math.max(storedCount, minVisible);
  if (visibleCount > storedCount) setState({ key: resetKey, count: visibleCount });

  const showMore = useCallback(
    () => setState({ key: resetKey, count: visibleCount + pageSize }),
    [resetKey, visibleCount, pageSize],
  );
  const collapse = useCallback(() => setState({ key: resetKey, count: pageSize }), [resetKey, pageSize]);

  return {
    visibleCount,
    hasMore: visibleCount < total,
    canCollapse: visibleCount > Math.max(pageSize, minVisible),
    showMore,
    collapse,
  };
}
