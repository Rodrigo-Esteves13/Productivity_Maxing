import { useCallback, useEffect, useRef, useState } from 'react';
import type { NotebookEntrySavePayload } from '../components/Notebook/entry/entryTypes';
import { describeSaveError } from '../components/Notebook/entry/notebookEntryConfig';
import { getHttpStatus } from '../lib/httpError';
import { EntryConflictError } from '../lib/notebookEntryConflict';
import type { NotebookEntry } from '../types/models';

// 'conflict' = someone saved the entry after it was opened here; nothing is
// saved until the user chooses (see EntryConflictBanner).
export type AutosaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error' | 'conflict';

// Idle time before saving automatically.
const AUTOSAVE_DELAY_MS = 1500;

interface UseEntryAutosaveOptions {
  // Only saves in edit mode.
  enabled: boolean;
  // false = the user turned auto save off: only saves with Ctrl+S, "Done" or
  // when leaving the entry (safety net against losing what was written).
  auto: boolean;
  // Must be memoized (useMemo): the effect reacts to reference changes.
  payload: NotebookEntrySavePayload;
  // Prevents saving (e.g. text above the backend limit).
  blocked: boolean;
  textLength: number;
  onSave: (payload: NotebookEntrySavePayload) => Promise<void>;
  // The save on leaving the entry failed: the editor has already unmounted, so
  // the caller keeps the copy and warns outside the editor.
  onLeaveSaveFailed?: (payload: NotebookEntrySavePayload) => void;
}

// Notebook auto save. Compares the serialized payload with the last saved
// one (baseline), so it only goes to the server when something really
// changed. JSON.stringify only runs when the timer fires - never on every
// pen movement on the whiteboard.
export function useEntryAutosave({
  enabled,
  auto,
  payload,
  blocked,
  textLength,
  onSave,
  onLeaveSaveFailed,
}: UseEntryAutosaveOptions) {
  const [status, setStatusState] = useState<AutosaveStatus>('idle');
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [error, setError] = useState('');
  // Current server version when there is a conflict.
  const [conflict, setConflict] = useState<NotebookEntry | null>(null);
  const statusRef = useRef<AutosaveStatus>('idle');
  const setStatus = useCallback((next: AutosaveStatus | ((prev: AutosaveStatus) => AutosaveStatus)) => {
    setStatusState((prev) => {
      const value = typeof next === 'function' ? next(prev) : next;
      statusRef.current = value;
      return value;
    });
  }, []);
  const onLeaveSaveFailedRef = useRef(onLeaveSaveFailed);
  onLeaveSaveFailedRef.current = onLeaveSaveFailed;

  const payloadRef = useRef(payload);
  payloadRef.current = payload;
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  const blockedRef = useRef(blocked);
  blockedRef.current = blocked;
  const textLengthRef = useRef(textLength);
  textLengthRef.current = textLength;
  const savedAtRef = useRef<Date | null>(null);

  // null = no baseline yet (not editing, or 1st render in edit mode).
  const baselineRef = useRef<string | null>(null);
  const inFlightRef = useRef<Promise<boolean> | null>(null);

  const flush = useCallback(async (): Promise<boolean> => {
    if (baselineRef.current === null) return true;
    if (inFlightRef.current) {
      await inFlightRef.current;
      return flush();
    }

    const current = payloadRef.current;
    const serialized = JSON.stringify(current);
    if (serialized === baselineRef.current) {
      setStatus((s) => (s === 'pending' ? (savedAtRef.current ? 'saved' : 'idle') : s));
      return true;
    }
    if (blockedRef.current) {
      setStatus('error');
      setError(describeSaveError(400, textLengthRef.current));
      return false;
    }

    setStatus('saving');
    setError('');
    const run = (async () => {
      try {
        await onSaveRef.current(current);
        baselineRef.current = serialized;
        const now = new Date();
        savedAtRef.current = now;
        setSavedAt(now);
        setStatus('saved');
        return true;
      } catch (err) {
        if (err instanceof EntryConflictError) {
          setConflict(err.current);
          setStatus('conflict');
          return false;
        }
        setError(describeSaveError(getHttpStatus(err), textLengthRef.current));
        setStatus('error');
        return false;
      } finally {
        inFlightRef.current = null;
      }
    })();
    inFlightRef.current = run;
    const ok = await run;
    // If the user typed while saving, saves the rest right away.
    if (ok && JSON.stringify(payloadRef.current) !== baselineRef.current) return flush();
    return ok;
  }, [setStatus]);

  const flushRef = useRef(flush);
  flushRef.current = flush;

  useEffect(() => {
    if (!enabled) {
      baselineRef.current = null;
      setStatus('idle');
    }
  }, [enabled, setStatus]);

  useEffect(() => {
    if (!enabled) return;
    if (baselineRef.current === null) {
      baselineRef.current = JSON.stringify(payload);
      return;
    }
    // With an open conflict nothing saves by itself (it would be another 409):
    // waits for the choice.
    if (statusRef.current === 'conflict') return;
    setStatus((s) => (s === 'saving' ? s : 'pending'));
    if (!auto) return;
    const timer = setTimeout(() => void flushRef.current(), AUTOSAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [enabled, auto, payload, setStatus]);

  // Switching entry / leaving the page: saves what was pending. If it fails
  // (network, 5xx, conflict) the error has nowhere left to show: hands the
  // copy to the caller instead of throwing it away.
  useEffect(
    () => () => {
      const leftWith = payloadRef.current;
      void flushRef.current().then((ok) => {
        if (!ok) onLeaveSaveFailedRef.current?.(leftWith);
      });
    },
    [],
  );

  // Conflict: "keep mine" saves over the current version (the caller has
  // already set that version as base); "use the other" drops the draft.
  const keepMine = useCallback(async (): Promise<boolean> => {
    setConflict(null);
    setStatus('pending');
    return flush();
  }, [flush, setStatus]);
  const discard = useCallback(() => {
    baselineRef.current = null;
    setConflict(null);
    setStatus('idle');
  }, [setStatus]);

  // Browser warning only if there really is something unsaved.
  const hasUnsaved = status === 'pending' || status === 'saving' || status === 'error' || status === 'conflict';
  useEffect(() => {
    if (!hasUnsaved) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasUnsaved]);

  return { status, savedAt, error, conflict, flush, keepMine, discard };
}
