import { useEffect, useRef } from 'react';

interface VisibleIntervalOptions {
  enabled?: boolean;
  /** Runs right on mount (and when `enabled` becomes true). */
  immediate?: boolean;
}

/**
 * setInterval that only runs while the tab is visible. On returning to the tab,
 * runs right away if an interval has passed since the last time (the tick that
 * fell while it was hidden). Before, each tab forgotten in the background kept
 * making requests every X seconds all day long.
 */
export function useVisibleInterval(
  callback: () => void,
  intervalMs: number,
  { enabled = true, immediate = false }: VisibleIntervalOptions = {},
): void {
  const callbackRef = useRef(callback);
  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  useEffect(() => {
    if (!enabled) return undefined;
    let lastRun = Date.now();
    const run = () => {
      lastRun = Date.now();
      callbackRef.current();
    };
    if (immediate) run();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') run();
    }, intervalMs);
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastRun >= intervalMs) run();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled, intervalMs, immediate]);
}
