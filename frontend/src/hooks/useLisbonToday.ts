import { useCallback, useEffect, useState } from 'react';
import { lisbonTodayKey } from '../lib/dateKey';
import { MS_PER_MINUTE } from '../lib/timeConstants';
import { useVisibleInterval } from './useVisibleInterval';

// How often (with the tab visible) to check whether the Lisbon day has
// changed. A minute is enough: midnight does not need to be to the second,
// and the request is only redone when the key actually changes.
const DAY_CHECK_INTERVAL_MS = MS_PER_MINUTE;

/**
 * "YYYY-MM-DD" key of today in Lisbon (the day the backend uses for
 * medication and mood), always current. Before, the hooks read the day
 * once on mount: a PWA reopened the next day showed yesterday's checks as
 * if they were today's and saved new intakes on yesterday (D-05). Reads
 * again on returning to the tab, on gaining focus and every minute while
 * visible.
 */
export function useLisbonToday(): string {
  const [today, setToday] = useState(lisbonTodayKey);

  // setState with the same value does not re-render.
  const check = useCallback(() => setToday(lisbonTodayKey()), []);
  useVisibleInterval(check, DAY_CHECK_INTERVAL_MS);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', check);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', check);
    };
  }, [check]);

  return today;
}
