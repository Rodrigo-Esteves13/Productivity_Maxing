import { POLL_MS } from '../lib/pollIntervals';
import { useCallback, useEffect, useState } from 'react';
import { getSocialPending, type SocialPendingCounts } from '../api/socialService';
import * as bus from '../lib/bus';
import { useLiveRefresh } from './useLiveRefresh';

// Safety polling: push and returning to the tab already refresh earlier.
const SOCIAL_PENDING_POLL_MS = POLL_MS.socialPending;

/**
 * How many things are waiting for a response from you in Social (friend
 * requests, note invites, requests to read your notes). Failures stay silent:
 * the counter is only a hint, it never blocks the navbar.
 */
export function useSocialPending(enabled: boolean): SocialPendingCounts | null {
  const [counts, setCounts] = useState<SocialPendingCounts | null>(null);

  const load = useCallback(() => {
    getSocialPending()
      .then(setCounts)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;
    load();
    return bus.on('social:changed', load);
  }, [enabled, load]);

  useLiveRefresh(load, { enabled, intervalMs: SOCIAL_PENDING_POLL_MS });

  // After signing out the previous session's number does not remain.
  return enabled ? counts : null;
}
