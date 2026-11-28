import { useCallback, useEffect, useState } from 'react';
import { deleteMoodLog, getMoodLogs, saveMoodLog } from '../api/wellbeingService';
import { toDateKey } from '../lib/dateKey';
import { MS_PER_DAY } from '../lib/timeConstants';
import { useLisbonToday } from './useLisbonToday';
import type { MoodLog, UpsertMoodInput } from '../types/models';

// How many days back the mood of a missed day can be recorded.
export const MOOD_MAX_PAST_DAYS = 90;

// Mood record of a day (today by default, or a missed earlier day): loads
// what already exists and saves (upsert).
export function useMoodToday() {
  // Lisbon day (the backend one). Changes at midnight and on returning to the
  // app, so today's mood is not saved over yesterday's (D-05).
  const today = useLisbonToday();
  // 0 = today, 1 = yesterday... To record a day that was left unrecorded.
  const [dayOffset, setDayOffset] = useState(0);
  const day = dayOffset === 0 ? today : toDateKey(new Date(Date.parse(today) - dayOffset * MS_PER_DAY));
  // The record keeps the day it belongs to: a response arriving after you
  // change day never shows on the wrong day.
  const [entry, setEntry] = useState<{ day: string; log: MoodLog | null }>({ day, log: null });
  const log = entry.day === day ? entry.log : null;
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  // Goes up on each save or delete: insights are only recalculated then.
  const [version, setVersion] = useState(0);
  // Goes up to reload the current day ("Tentar de novo" button).
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    // New day: yesterday's record is no longer today's.
    setIsLoading(true);
    setError(false);
    getMoodLogs(day, day)
      .then((logs) => {
        if (!cancelled) setEntry({ day, log: logs[0] ?? null });
      })
      .catch(() => {
        if (!cancelled) setError(true);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [day, reloadCount]);

  const save = useCallback(
    async (input: UpsertMoodInput): Promise<boolean> => {
      setIsSaving(true);
      try {
        const saved = await saveMoodLog(day, input);
        setEntry({ day, log: saved });
        setVersion((n) => n + 1);
        return true;
      } catch {
        return false;
      } finally {
        setIsSaving(false);
      }
    },
    [day],
  );

  // Deletes the day record (a wrong record no longer stays forever).
  const clear = useCallback(async (): Promise<boolean> => {
    setIsSaving(true);
    try {
      await deleteMoodLog(day);
      setEntry({ day, log: null });
      setVersion((n) => n + 1);
      return true;
    } catch {
      return false;
    } finally {
      setIsSaving(false);
    }
  }, [day]);

  return {
    version,
    today,
    day,
    dayOffset,
    setDayOffset: (offset: number) => setDayOffset(Math.min(MOOD_MAX_PAST_DAYS, Math.max(0, offset))),
    log, isLoading, error, isSaving,
    reload: () => setReloadCount((n) => n + 1),
    save,
    clear,
  };
}
