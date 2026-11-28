import { useCallback } from 'react';
import { getSharedWithMe, respondToInvitation, type SharedWithMeItem } from '../api/notebookShareService';
import { useLivePolled } from './useLivePolled';
import * as bus from '../lib/bus';

/** ok=false if it failed; note token when accepted (to open it right away). */
export interface InvitationAnswer {
  ok: boolean;
  token: string | null;
}

export interface UseSharedWithMeResult {
  items: SharedWithMeItem[];
  isLoading: boolean;
  hasError: boolean;
  /** Accept/decline an invite. */
  respond: (requestId: string, accept: boolean) => Promise<InvitationAnswer>;
}

// Default safety polling (push and returning to the tab already refresh).
const DEFAULT_POLL_MS = 15000;
const NO_ITEMS: SharedWithMeItem[] = [];

export function useSharedWithMe({ intervalMs = DEFAULT_POLL_MS }: { intervalMs?: number } = {}): UseSharedWithMeResult {
  // A pending request becomes approved without F5 (push + polling).
  const { data: items, isLoading, hasError, load } = useLivePolled({
    fetcher: getSharedWithMe,
    initial: NO_ITEMS,
    intervalMs,
  });

  const respond = useCallback(
    async (requestId: string, accept: boolean): Promise<InvitationAnswer> => {
      try {
        const { token } = await respondToInvitation(requestId, accept);
        bus.emit('social:changed');
        void load(true);
        return { ok: true, token };
      } catch {
        return { ok: false, token: null };
      }
    },
    [load],
  );

  return { items, isLoading, hasError, respond };
}
