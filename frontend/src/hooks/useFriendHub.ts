import { POLL_MS } from '../lib/pollIntervals';
import { useCallback, useEffect, useState } from 'react';
import { getFriendHub, type FriendHub } from '../api/socialHubService';
import { getHttpStatus } from '../lib/httpError';
import { useLiveRefresh } from './useLiveRefresh';

const HTTP_NOT_FOUND = 404;

export type FriendHubState = 'loading' | 'ready' | 'not_friends' | 'error';

/** Everything you share with a friend, refreshed on its own (push + polling). */
export function useFriendHub(userId: string | undefined) {
  const [hub, setHub] = useState<FriendHub | null>(null);
  const [state, setState] = useState<FriendHubState>('loading');

  const load = useCallback(
    async (silent: boolean) => {
      if (!userId) return;
      if (!silent) setState('loading');
      try {
        setHub(await getFriendHub(userId));
        setState('ready');
      } catch (caught) {
        // No longer friends (or never were): 404 from the server.
        if (getHttpStatus(caught) === HTTP_NOT_FOUND) {
          setHub(null);
          setState('not_friends');
        } else if (!silent) {
          setState('error');
        }
      }
    },
    [userId],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  useLiveRefresh(() => void load(true), { enabled: state === 'ready', intervalMs: POLL_MS.friendHub });

  return { hub, state, reload: () => load(true) };
}
