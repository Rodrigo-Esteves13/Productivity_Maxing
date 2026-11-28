import { useCallback, useEffect, useRef } from 'react';
import { useVisibleInterval } from './useVisibleInterval';
import { createLiveRefreshScheduler, type LiveRefreshHandle } from '../lib/liveRefreshScheduler';

interface LiveRefreshOptions {
  enabled: boolean;
  /** Interval of the safety polling (only runs with the tab visible). */
  intervalMs?: number;
}

// A single coordinator and a single set of listeners for the whole app.
const scheduler = createLiveRefreshScheduler(() => document.visibilityState === 'visible');

// Returning to the tab fires visibilitychange AND focus almost at the same
// time: the coordinator merges both (queue and minimum interval per screen).
const onReturn = () => scheduler.requestAll();
const onMessage = (event: MessageEvent) => {
  const data = event.data as { type?: unknown } | null;
  if (data && data.type === 'pmaxing-push') scheduler.pushAll();
};

// The listeners exist while there is at least one registered screen.
function subscribe(run: () => void): { handle: LiveRefreshHandle; release: () => void } {
  if (scheduler.size() === 0) {
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('focus', onReturn);
    navigator.serviceWorker?.addEventListener('message', onMessage);
  }
  const handle = scheduler.register(run);
  return {
    handle,
    release: () => {
      handle.unregister();
      if (scheduler.size() > 0) return;
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('focus', onReturn);
      navigator.serviceWorker?.removeEventListener('message', onMessage);
    },
  };
}

/**
 * Keeps a screen fresh without F5: redoes the request (a) when a push
 * arrives (the service worker notifies open windows), (b) when the tab
 * becomes visible/focused again, (c) every X seconds while visible.
 * Polling covers the case of the push not arriving (browser without
 * permission, iOS...). Several screens at the same time ask the same
 * coordinator for a turn, which staggers the requests.
 */
export function useLiveRefresh(refresh: () => void, { enabled, intervalMs = 10000 }: LiveRefreshOptions): void {
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  const handleRef = useRef<LiveRefreshHandle | null>(null);
  const run = useCallback(() => handleRef.current?.request(), []);
  useVisibleInterval(run, intervalMs, { enabled });

  useEffect(() => {
    if (!enabled) return undefined;
    const { handle, release } = subscribe(() => refreshRef.current());
    handleRef.current = handle;
    return () => {
      handleRef.current = null;
      release();
    };
  }, [enabled]);
}
