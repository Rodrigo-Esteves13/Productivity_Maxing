import { useEffect } from 'react';
import { ON_BY_DEFAULT, usePersistedState } from './usePersistedState';

// Screen always on during Focus (Screen Wake Lock API). The browser releases
// the lock on its own when the tab is hidden, so it requests it again on
// return. Without support (old browsers) it does nothing.

const STORAGE_KEY = 'pm-focus-keep-screen-on';

export function isWakeLockSupported(): boolean {
  return typeof navigator !== 'undefined' && 'wakeLock' in navigator;
}

// On by default: someone studying with the phone resting does not want the screen to turn off.
export function useKeepScreenOnPref() {
  const [keepScreenOn, setKeepScreenOn] = usePersistedState(STORAGE_KEY, ON_BY_DEFAULT);
  return { keepScreenOn, setKeepScreenOn };
}

interface WakeLockHost {
  visibilityState: DocumentVisibilityState;
  addEventListener: (type: 'visibilitychange', fn: () => void) => void;
  removeEventListener: (type: 'visibilitychange', fn: () => void) => void;
}

/** Holds the screen lock and requests it again when the tab returns. Returns the release function. */
export function holdWakeLock(wakeLock: WakeLock, host: WakeLockHost): () => void {
  let sentinel: WakeLockSentinel | null = null;
  let cancelled = false;

  const acquire = async () => {
    if (host.visibilityState !== 'visible') return;
    try {
      const lock = await wakeLock.request('screen');
      if (cancelled) void lock.release();
      else sentinel = lock;
    } catch {
      // Refused (low battery, browser policy): carries on without a lock.
    }
  };

  const onVisibility = () => {
    if (host.visibilityState === 'visible' && (!sentinel || sentinel.released)) void acquire();
  };

  void acquire();
  host.addEventListener('visibilitychange', onVisibility);
  return () => {
    cancelled = true;
    host.removeEventListener('visibilitychange', onVisibility);
    if (sentinel && !sentinel.released) void sentinel.release();
  };
}

export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !isWakeLockSupported()) return;
    return holdWakeLock(navigator.wakeLock, document);
  }, [active]);
}
