import { useCallback, useEffect, useRef, useState } from 'react';
import { previewScheduleSync, syncSchedule } from '../api/calendarService';
import type { SchedulePreview, ScheduleSyncResult } from '../api/calendarService';
import * as bus from '../lib/bus';
import { useCalendarStatus } from './useCalendarStatus';

type ReviewPhase = 'closed' | 'review' | 'syncing' | 'done' | 'error';

// Several changes in a row (e.g. creating a location and right after 3
// shifts) request a single modal, computed over the final state.
const DEBOUNCE_MS = 700;

export function useCalendarSyncReview() {
  const connected = useCalendarStatus();
  const [phase, setPhase] = useState<ReviewPhase>('closed');
  const [preview, setPreview] = useState<SchedulePreview | null>(null);
  const [result, setResult] = useState<ScheduleSyncResult | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // If the modal is already open, new requests must not close it or swap
  // what the person is reading. Synced in an effect (not during render) so
  // React Compiler can optimize the hook.
  const phaseRef = useRef<ReviewPhase>('closed');
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  const openReview = useCallback(async (force: boolean) => {
    if (phaseRef.current !== 'closed') return;
    try {
      const next = await previewScheduleSync();
      const hasChanges = next.create + next.update + next.remove > 0;
      if (!hasChanges && !force) return;
      setPreview(next);
      setResult(null);
      setPhase('review');
    } catch {
      // Fail silently when it was automatic (there is nothing useful to say to
      // someone who only changed a shift); only the manual button shows an error.
      if (force) setPhase('error');
    }
  }, []);

  useEffect(() => {
    // Without Google Calendar connected there is nothing to review.
    if (!connected) return;

    const unsubscribe = bus.on('calendar:syncReview', ({ force }) => {
      clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => void openReview(force), DEBOUNCE_MS);
    });
    return () => {
      clearTimeout(timerRef.current);
      unsubscribe();
    };
  }, [connected, openReview]);

  const confirm = useCallback(async () => {
    try {
      setPhase('syncing');
      setResult(await syncSchedule());
      setPhase('done');
    } catch {
      setPhase('error');
    }
  }, []);

  // "Deny": closes without writing anything to the calendar.
  const deny = useCallback(() => {
    setPhase('closed');
    setPreview(null);
  }, []);

  return { phase, preview, result, confirm, deny };
}
