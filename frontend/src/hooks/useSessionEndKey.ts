import { useState } from 'react';
import { useActiveStudySession } from '../context/useActiveStudySession';
import type { DataDomain } from '../lib/domainEvents';
import { useDomainKey } from './useDomainVersion';

const STUDY_DOMAINS: readonly DataDomain[] = ['studySessions'];

// Refetch key of the study statistics: the id of the last session that ENDED
// (null until one ends). Unlike the active session id, it does not change when
// a session starts (nothing changed in the statistics), only when it stops.
export function useSessionEndKey(): string | null {
  const { activeSession } = useActiveStudySession();
  const currentId = activeSession?.id ?? null;
  const [previousId, setPreviousId] = useState<string | null>(currentId);
  const [endedId, setEndedId] = useState<string | null>(null);
  if (currentId !== previousId) {
    setPreviousId(currentId);
    if (previousId !== null) setEndedId(previousId);
  }
  return endedId;
}

// Refetch key of everything that depends on study sessions: changes when a
// session ends (useSessionEndKey) and when another part of the app creates,
// fixes or deletes a session, or uses a rest day (lib/domainEvents).
// `domains`: other domains the data also depends on (e.g. tasks and grades for
// the forecasts). Pass a constant, not a new array.
export function useStudyDataKey(domains: readonly DataDomain[] = STUDY_DOMAINS): string {
  return useDomainKey(domains, useSessionEndKey());
}
