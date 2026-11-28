import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { useIncrementalReveal } from './useIncrementalReveal';
import { minVisibleForIndex } from '../lib/incrementalReveal';

// Tasks rendered at a time in the table, board, grid and timeline.
export const TASKS_PAGE_SIZE = 50;

// When printing, the list must come out whole. flushSync: the browser takes the
// "snapshot" right after beforeprint.
function useIsPrinting(): boolean {
  const [isPrinting, setIsPrinting] = useState(false);
  useEffect(() => {
    const start = () => flushSync(() => setIsPrinting(true));
    const end = () => setIsPrinting(false);
    window.addEventListener('beforeprint', start);
    window.addEventListener('afterprint', end);
    return () => {
      window.removeEventListener('beforeprint', start);
      window.removeEventListener('afterprint', end);
    };
  }, []);
  return isPrinting;
}

// Renders a large list in chunks. Only affects what appears: selection, drag,
// shortcuts, search and export still work on the full list.
// `resetKey` (period, filters, order) goes back to the first block; editing a
// task does not. `keepIndex` is a row that must stay visible.
export function useRevealedTasks<T>(items: T[], resetKey?: string, keepIndex = -1) {
  const { visibleCount, hasMore, showMore } = useIncrementalReveal(
    items.length,
    TASKS_PAGE_SIZE,
    resetKey,
    minVisibleForIndex(keepIndex, TASKS_PAGE_SIZE),
  );
  const isPrinting = useIsPrinting();
  const isCut = hasMore && !isPrinting;

  return {
    visible: isCut ? items.slice(0, visibleCount) : items,
    remaining: isCut ? items.length - visibleCount : 0,
    showMore,
  };
}
