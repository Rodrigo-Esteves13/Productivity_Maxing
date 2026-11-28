import { useCallback, useEffect, useState } from 'react';
import { useLiveRefresh } from './useLiveRefresh';
import * as bus from '../lib/bus';
import { runPolledAction, runPolledLoad } from '../lib/polledLoad';
import { useFeedback } from '../context/useFeedback';
import { translateNow } from '../i18n/translate';

interface LivePolledOptions<T> {
  /** Must be a stable function (defined outside the component). */
  fetcher: () => Promise<T>;
  /** Value before the first response (also stable). */
  initial: T;
  intervalMs: number;
  enabled?: boolean;
}

// Base of the Social cards (F-29): reads on mount, refreshes silently (push,
// returning to the tab, polling and actions done on another card) and
// handles the writes.
export function useLivePolled<T>({ fetcher, initial, intervalMs, enabled = true }: LivePolledOptions<T>) {
  const [data, setData] = useState<T>(initial);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const { notify } = useFeedback();

  const load = useCallback(
    (silent = false) => runPolledLoad(fetcher, silent, { setData, setIsLoading, setHasError }),
    [fetcher],
  );

  useEffect(() => {
    if (enabled) void load();
  }, [enabled, load]);

  // New requests appear without F5 (push, returning to the tab, polling).
  useLiveRefresh(() => void load(true), { enabled, intervalMs });
  // Action on another Social card (e.g. accepting a notes request): reads
  // again silently. The GET repeated by the emitter itself is merged by the
  // dedupe.
  useEffect(() => {
    if (!enabled) return undefined;
    return bus.on('social:changed', () => void load(true));
  }, [enabled, load]);

  // F-54: the same message for any failed Social write.
  const notifyActionError = useCallback(() => notify(translateNow('social.actionError'), 'error'), [notify]);

  const run = useCallback(
    (action: () => Promise<unknown>): Promise<boolean> =>
      // Accept/decline/remove/block: the button stays the same, so the failure has
      // to be visible.
      runPolledAction(action, { onChanged: () => bus.emit('social:changed'), reload: () => load(true), onError: notifyActionError }),
    [load, notifyActionError],
  );

  return { data, setData, isLoading, hasError, load, run, notifyActionError };
}
