import { useEffect, useState } from 'react';
import { getWorkShiftRange } from '../api/workShiftsService';
import type { WorkShiftOccurrence } from '../types/models';

// Shifts expanded to a concrete range (the week visible in
// WeekGrid). `refreshKey` changes when the user adds/removes shifts.
// withSkipped: the weekly grid also gets those that do not happen (day off,
// vacation, holiday), to show them struck through.
export function useWorkShiftRange(fromKey: string, toKey: string, refreshKey: number, withSkipped = false) {
  const [occurrences, setOccurrences] = useState<WorkShiftOccurrence[]>([]);

  useEffect(() => {
    let cancelled = false;
    getWorkShiftRange(fromKey, toKey, withSkipped)
      .then((data) => {
        if (!cancelled) setOccurrences(data);
      })
      // Failing here must not break the class grid: it only stops
      // showing the shifts on top.
      .catch(() => {
        if (!cancelled) setOccurrences([]);
      });
    return () => {
      cancelled = true;
    };
  }, [fromKey, toKey, refreshKey, withSkipped]);

  return occurrences;
}
