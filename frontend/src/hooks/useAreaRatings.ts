import { useCallback, useEffect, useRef, useState } from 'react';
import { getAreaRatings, setAreaRating } from '../api/areaRatingsService';
import { createLatestWinsQueue } from '../lib/latestWinsQueue';
import { RATING_DOMAINS } from '../lib/domainEvents';
import * as bus from '../lib/bus';
import { useDomainKey } from './useDomainVersion';
import type { AreaRatingField } from '../types/models';

type Values = Record<AreaRatingField, number | null>;
const EMPTY: Values = { teacherRating: null, courseLiking: null };

// Queued writes per areaId+field: only the last value reaches the server.
const enqueueWrite = createLatestWinsQueue();

type RatingRows = Awaited<ReturnType<typeof getAreaRatings>>;

// A change notice reaches all mounted cards at the same time: a single
// shared GET per notice instead of one per card. A new notice always
// requests a new GET (the previous one may no longer have the latest
// copy).
let changedRefetch: { change: object; rows: Promise<RatingRows> } | null = null;
function refetchAfterChange(change: object): Promise<RatingRows> {
  if (changedRefetch?.change === change) return changedRefetch.rows;
  const rows = getAreaRatings();
  const entry = { change, rows };
  changedRefetch = entry;
  const clear = () => {
    if (changedRefetch === entry) changedRefetch = null;
  };
  rows.then(clear, clear);
  return rows;
}

// Private ratings (1 to 5) of the teacher and of the course. Updates on
// screen immediately and rolls back if the server refuses.
export function useAreaRatings(areaId: string) {
  const [values, setValues] = useState<Values>(EMPTY);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const valuesRef = useRef<Values>(EMPTY);
  // Last value confirmed by the server, to roll back to if the write fails.
  const confirmedRef = useRef<Values>(EMPTY);
  // Writes of this card still to be confirmed.
  const pendingWritesRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setLoadError(false);
    getAreaRatings()
      .then((rows) => {
        const row = rows.find((r) => r.areaId === areaId);
        if (!cancelled) {
          const loaded = row ? { teacherRating: row.teacherRating, courseLiking: row.courseLiking } : EMPTY;
          valuesRef.current = loaded;
          confirmedRef.current = loaded;
          setValues(loaded);
        }
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [areaId]);

  // Another course changed the teacher rating: the server may have copied it
  // to this one, so it reads again.
  useEffect(() => {
    let active = true;
    const unsubscribe = bus.on('areaRatings:teacherChanged', (change) => {
      if (change.areaId === areaId) return;
      // Write of this card still on the way: the read could bring the old value
      // and overwrite what the person has just chosen.
      if (pendingWritesRef.current > 0) return;
      refetchAfterChange(change)
        .then((rows) => {
          if (!active || pendingWritesRef.current > 0) return;
          const row = rows.find((r) => r.areaId === areaId);
          const teacherRating = row?.teacherRating ?? null;
          valuesRef.current = { ...valuesRef.current, teacherRating };
          confirmedRef.current = { ...confirmedRef.current, teacherRating };
          setValues(valuesRef.current);
        })
        .catch(() => undefined);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [areaId]);

  const change = useCallback(
    async (field: AreaRatingField, next: number | null) => {
      setError(false);
      valuesRef.current = { ...valuesRef.current, [field]: next };
      setValues(valuesRef.current);
      pendingWritesRef.current += 1;
      try {
        await enqueueWrite(`${areaId}:${field}`, async () => {
          await setAreaRating(areaId, field, next);
          confirmedRef.current = { ...confirmedRef.current, [field]: next };
          if (field === 'teacherRating') {
            bus.emit('areaRatings:teacherChanged', { areaId });
          }
        });
      } catch {
        // Only rolls back if no more recent change touched this field.
        if (valuesRef.current[field] === next) {
          valuesRef.current = { ...valuesRef.current, [field]: confirmedRef.current[field] };
          setValues(valuesRef.current);
        }
        setError(true);
      } finally {
        pendingWritesRef.current -= 1;
      }
    },
    [areaId],
  );

  return { ...values, isLoading, error, loadError, change };
}

// Cheap check (GET /area-ratings) that at least one rating exists, so the
// Dashboard only requests the statistics when they make sense.
export function useHasAnyRating() {
  const [state, setState] = useState<{ isLoading: boolean; hasAny: boolean }>({ isLoading: true, hasAny: false });
  // The first rating given on another card makes the summary appear without F5.
  const ratingsKey = useDomainKey(RATING_DOMAINS);
  useEffect(() => {
    let cancelled = false;
    getAreaRatings()
      .then((rows) => {
        if (!cancelled) setState({ isLoading: false, hasAny: rows.some((r) => r.teacherRating !== null || r.courseLiking !== null) });
      })
      .catch(() => {
        if (!cancelled) setState({ isLoading: false, hasAny: false });
      });
    return () => {
      cancelled = true;
    };
  }, [ratingsKey]);
  return state;
}
