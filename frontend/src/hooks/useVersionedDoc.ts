import { useCallback, useEffect, useRef, useState } from 'react';
import { HTTP_CONFLICT, getHttpStatus } from '../lib/httpError';

const HTTP_FORBIDDEN = 403;
import { useLiveRefresh } from './useLiveRefresh';

// Text edited by several people (Pad, class group note) with optimistic
// concurrency: saves on top of the loaded version; if someone saved first, the
// backend answers 409 with the current version and the user chooses.
export type VersionedDocStatus = 'loading' | 'saved' | 'dirty' | 'saving' | 'conflict' | 'error';

export interface VersionedSnapshot<D> {
  doc: D;
  version: number;
}

interface UseVersionedDocOptions<D> {
  // Changes when the open document changes (e.g. another slug): reloads everything.
  key: string;
  load: () => Promise<VersionedSnapshot<D>>;
  save: (doc: D, baseVersion: number) => Promise<VersionedSnapshot<D>>;
  // Extracts the current version from the body of a 409.
  parseConflict: (body: unknown) => VersionedSnapshot<D> | null;
  enabled?: boolean;
  // 403 on save: lost the permission (pad locked by another account, class group
  // note closed by the representative). The caller reloads the permissions so
  // the editor switches to read only instead of "keep typing".
  onForbidden?: () => void;
}

export const VERSIONED_SAVE_DEBOUNCE_MS = 800;
export const VERSIONED_POLL_MS = 3000;

function conflictBody(error: unknown): unknown {
  return (error as { response?: { data?: unknown } } | null)?.response?.data;
}

export function useVersionedDoc<D>({ key, load, save, parseConflict, enabled = true, onForbidden }: UseVersionedDocOptions<D>) {
  const [doc, setDoc] = useState<D | null>(null);
  const [status, setStatus] = useState<VersionedDocStatus>('loading');
  const [remote, setRemote] = useState<VersionedSnapshot<D> | null>(null);

  // Refs so timers and responses always read the latest state.
  const docRef = useRef<D | null>(null);
  const versionRef = useRef(0);
  const statusRef = useRef<VersionedDocStatus>('loading');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fns = useRef({ load, save, parseConflict });
  const onForbiddenRef = useRef(onForbidden);
  onForbiddenRef.current = onForbidden;
  // Defined further below; in a ref so the load cleanup can call it.
  const flushOnLeaveRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    fns.current = { load, save, parseConflict };
  }, [load, save, parseConflict]);

  const setStatusBoth = useCallback((next: VersionedDocStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const apply = useCallback(
    (snapshot: VersionedSnapshot<D>) => {
      docRef.current = snapshot.doc;
      versionRef.current = snapshot.version;
      setDoc(snapshot.doc);
      setRemote(null);
      setStatusBoth('saved');
    },
    [setStatusBoth],
  );

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    setStatusBoth('loading');
    fns.current
      .load()
      .then((snapshot) => {
        if (!cancelled) apply(snapshot);
      })
      .catch(() => {
        if (!cancelled) setStatusBoth('error');
      });
    return () => {
      cancelled = true;
      if (timerRef.current) clearTimeout(timerRef.current);
      // Leaving (or switching document) with unsaved text: saves now, without
      // waiting for the debounce. Before, the last 800 ms (or an error pending
      // retry) were lost without warning.
      flushOnLeaveRef.current();
    };
  }, [key, enabled, apply, setStatusBoth]);

  const flush = useCallback(
    async (baseVersion = versionRef.current) => {
      const draft = docRef.current;
      if (draft === null) return;
      setStatusBoth('saving');
      try {
        const saved = await fns.current.save(draft, baseVersion);
        versionRef.current = saved.version;
        // If the user typed during the request, it remains to be saved.
        if (docRef.current === draft) setStatusBoth('saved');
        else setStatusBoth('dirty');
      } catch (error) {
        const current = getHttpStatus(error) === HTTP_CONFLICT ? fns.current.parseConflict(conflictBody(error)) : null;
        if (current) {
          setRemote(current);
          setStatusBoth('conflict');
        } else {
          setStatusBoth('error');
          if (getHttpStatus(error) === HTTP_FORBIDDEN) onForbiddenRef.current?.();
        }
      }
    },
    [setStatusBoth],
  );

  // Saves after a pause in typing; with an open conflict it saves nothing.
  useEffect(() => {
    if (status !== 'dirty') return undefined;
    timerRef.current = setTimeout(() => void flush(), VERSIONED_SAVE_DEBOUNCE_MS);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [status, doc, flush]);

  const change = useCallback(
    (next: D) => {
      docRef.current = next;
      setDoc(next);
      // During a request, the end of the flush sees it changed and marks 'dirty'; marking
      // now would schedule a second request with the old version (409 with itself).
      if (statusRef.current !== 'conflict' && statusRef.current !== 'saving') setStatusBoth('dirty');
    },
    [setStatusBoth],
  );

  // "Fire and forget" save on leaving: the component may no longer exist,
  // so it does not touch state. Conflicts are left out (saving would
  // overwrite the others' version without the user choosing).
  flushOnLeaveRef.current = () => {
    const draft = docRef.current;
    if (draft === null || (statusRef.current !== 'dirty' && statusRef.current !== 'error')) return;
    fns.current.save(draft, versionRef.current).catch(() => undefined);
  };

  // Closing the tab / app in the background (pagehide covers iOS, where
  // beforeunload does not run): saves what is pending and warns if anything remains.
  const hasUnsaved = status === 'dirty' || status === 'saving' || status === 'error' || status === 'conflict';
  useEffect(() => {
    if (!hasUnsaved) return undefined;
    const onPageHide = () => flushOnLeaveRef.current();
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [hasUnsaved]);

  // Polling: only brings in others' changes when there is nothing unsaved here.
  const refresh = useCallback(() => {
    if (statusRef.current !== 'saved') return;
    fns.current
      .load()
      .then((snapshot) => {
        if (statusRef.current === 'saved' && snapshot.version !== versionRef.current) apply(snapshot);
      })
      .catch(() => undefined);
  }, [apply]);
  useLiveRefresh(refresh, { enabled: enabled && status === 'saved', intervalMs: VERSIONED_POLL_MS });

  // Conflict: keep the others' version, or save mine on top.
  const takeRemote = useCallback(() => {
    if (remote) apply(remote);
  }, [remote, apply]);
  const keepMine = useCallback(() => {
    if (!remote) return;
    setRemote(null);
    void flush(remote.version);
  }, [remote, flush]);

  return { doc, status, remote, change, takeRemote, keepMine, retry: () => void flush() };
}
