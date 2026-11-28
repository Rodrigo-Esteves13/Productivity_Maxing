import { POLL_MS } from '../lib/pollIntervals';
import { getMyShares, type MyShare } from '../api/socialHubService';
import { useLivePolled } from './useLivePolled';

const NO_SHARES: MyShare[] = [];

/** Your shared notes, who sees them and what awaits your decision. */
export function useMyShares({ enabled = true }: { enabled?: boolean } = {}) {
  // New requests via the link appear without F5 (push + safety polling).
  const { data: items, isLoading, hasError } = useLivePolled({
    fetcher: getMyShares,
    initial: NO_SHARES,
    intervalMs: POLL_MS.myShares,
    enabled,
  });

  const waitingCount = items.reduce((sum, s) => sum + s.pendingRequests + s.pendingProposals, 0);
  return { items, isLoading, hasError, waitingCount };
}
