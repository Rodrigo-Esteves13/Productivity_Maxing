// React free logic of the cards that update themselves (see
// hooks/useLivePolled).

export interface PolledLoadSink<T> {
  setData: (data: T) => void;
  setIsLoading: (isLoading: boolean) => void;
  setHasError: (hasError: boolean) => void;
}

/**
 * One read. `silent` (background refresh) does not show "loading" and
 * a failure keeps what was already on screen. Never throws.
 */
export async function runPolledLoad<T>(
  fetcher: () => Promise<T>,
  silent: boolean,
  { setData, setIsLoading, setHasError }: PolledLoadSink<T>,
): Promise<void> {
  if (!silent) setIsLoading(true);
  try {
    setData(await fetcher());
    setHasError(false);
  } catch {
    if (!silent) setHasError(true);
  } finally {
    if (!silent) setIsLoading(false);
  }
}

/**
 * One write: if it succeeds, notifies the other cards and reads again; if it fails,
 * calls `onError`. Returns whether the write succeeded.
 */
export async function runPolledAction(
  action: () => Promise<unknown>,
  { onChanged, reload, onError }: { onChanged: () => void; reload: () => Promise<void>; onError: () => void },
): Promise<boolean> {
  try {
    await action();
    onChanged();
    await reload();
    return true;
  } catch {
    onError();
    return false;
  }
}
