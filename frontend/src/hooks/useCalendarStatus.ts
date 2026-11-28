// src/hooks/useCalendarStatus.ts
import { useEffect, useState } from 'react';
import { getCalendarStatus } from '../api/calendarService';

// Module-level cache: the Dashboard may render dozens of
// TaskCard/TaskTableRow, each using this hook - without this, there would
// be one GET /calendar/status per rendered task. Valid until
// refreshCalendarStatus() is called (e.g. after returning from the OAuth
// redirect, or connecting/disconnecting Calendar in Profile).
let cachedStatus: boolean | null = null;
let pendingRequest: Promise<boolean> | null = null;
// True when the last request failed (the shown value is provisional).
let lastFetchFailed = false;

// Subscribers = all components with useCalendarStatus() mounted right
// now. Without this, refreshCalendarStatus() only cleared the
// module-level cache - a CalendarSyncButton already mounted on the
// Dashboard kept the old `connected` in its own useState until remount
// (e.g. switching pages), which left the sync button "lit" even after the
// person disconnected the account in Profile in the same session.
// Notifying subscribers is what makes disconnect/connect instant across
// the whole app.
const subscribers = new Set<(value: boolean | null) => void>();

function notifySubscribers(value: boolean | null) {
  subscribers.forEach((listener) => listener(value));
}

/** Shared state (requests once, reuses the good response). Exported for tests. */
export async function fetchStatus(): Promise<boolean> {
  if (cachedStatus !== null) return cachedStatus;
  if (!pendingRequest) {
    pendingRequest = getCalendarStatus()
      .then((res) => {
        cachedStatus = res.connected;
        lastFetchFailed = false;
        notifySubscribers(res.connected);
        return res.connected;
      })
      .catch(() => {
        // Temporary failure (e.g. Render cold start) is NOT cached as "not
        // connected": cachedStatus stays null and the next mount or returning to
        // the app tries again. Before it stayed false until a reload (a-09 /
        // F-07). For now components treat it as not connected.
        lastFetchFailed = true;
        notifySubscribers(false);
        return false;
      })
      .finally(() => {
        pendingRequest = null;
      });
  }
  return pendingRequest;
}

/** Call after any action that may have changed the connection state
 * (e.g. returning from the /auth/google/link-calendar flow, or
 * connecting/disconnecting in Profile). Invalidates the cache AND notifies
 * all mounted components right away, which show "loading" again until the
 * new GET /calendar/status responds. */
export function refreshCalendarStatus(): void {
  cachedStatus = null;
  notifySubscribers(null);
  fetchStatus();
}

/** Call on logout/login: the cache belongs to ONE user. Without this, after
 * signing out and into another account (SPA, no reload) the state of the
 * previous account was shown (F-07). Does not request: the next mounted
 * component does. */
export function resetCalendarStatus(): void {
  cachedStatus = null;
  lastFetchFailed = false;
  notifySubscribers(null);
}

/** null = loading, true/false = result. Shared between all components that
 * call it - a single network call serves all of them, and
 * refreshCalendarStatus() updates them all at the same time. */
export function useCalendarStatus(): boolean | null {
  const [connected, setConnected] = useState<boolean | null>(cachedStatus);

  useEffect(() => {
    subscribers.add(setConnected);

    // If another component has already fired the fetch in the meantime and the
    // cache is out of sync with the local state (e.g. this hook mounted after
    // a refreshCalendarStatus()), align right away without waiting for another
    // effect.
    if (cachedStatus !== connected) {
      setConnected(cachedStatus);
    }

    fetchStatus().then(setConnected);

    // If the last request failed, tries again on returning to the app.
    const retryIfFailed = () => {
      if (lastFetchFailed && cachedStatus === null && document.visibilityState === 'visible') {
        void fetchStatus();
      }
    };
    document.addEventListener('visibilitychange', retryIfFailed);
    window.addEventListener('focus', retryIfFailed);

    return () => {
      subscribers.delete(setConnected);
      document.removeEventListener('visibilitychange', retryIfFailed);
      window.removeEventListener('focus', retryIfFailed);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return connected;
}
