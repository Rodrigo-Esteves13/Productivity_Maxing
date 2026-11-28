import { useCallback, useEffect, useState } from 'react';
import { useActiveStudySession } from '../context/useActiveStudySession';
import { isIdle, readLastActivity, touchActivity } from '../lib/idleClock';
import { useVisibleInterval } from './useVisibleInterval';

const CHECK_INTERVAL_MS = 30_000;

// While there is an active session, detects that the person stopped
// interacting with the app (in any tab) and returns the instant of the last
// activity, to ask "are you still studying?". Never stops the session on its
// own: reading a book without touching the screen is studying.
export function useIdleSession() {
  const { activeSession } = useActiveStudySession();
  const [idleSince, setIdleSince] = useState<number | null>(null);

  const check = useCallback(() => {
    const last = readLastActivity();
    setIdleSince(last !== null && isIdle(last, Date.now()) ? last : null);
  }, []);

  useVisibleInterval(check, CHECK_INTERVAL_MS, { enabled: Boolean(activeSession) });

  useEffect(() => {
    if (!activeSession) {
      setIdleSince(null);
      return;
    }
    // On returning to this tab checks right away, instead of waiting for the
    // next cycle.
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [activeSession, check]);

  const stillHere = useCallback(() => {
    touchActivity();
    setIdleSince(null);
  }, []);

  return { idleSince, stillHere };
}
