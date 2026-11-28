import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  getActiveStudySession,
  startStudySession,
  stopStudySession,
  heartbeatStudySession,
  type StartStudySessionInput,
  type StopStudySessionInput,
} from '../api/studySessionsService';
import type { StudySession } from '../types/models';
import { useAuth } from './useAuth';
import { StudyClockContext, StudySessionContext } from './study-session-context';
import { getApiMessage, getHttpStatus, HTTP_CONFLICT } from '../lib/httpError';
import { announceSessionChanged, onSessionChangedElsewhere } from '../lib/focusChannel';
import { startActivityTracking } from '../lib/idleClock';
import {
  clearBreak,
  clearPlan,
  loadBreak,
  loadPlan,
  remainingSeconds as computeRemaining,
  saveBreak,
  savePlan,
  type ResumeSpec,
  type RestBreak,
  type TimerPlan,
} from '../lib/focusTimer';
import { translateNow } from '../i18n/translate';
import { useFeedback } from './useFeedback';

const HTTP_NOT_FOUND = 404;
// On stop: the session no longer exists or was already stopped
// (auto-close, another tab or another device). The screen resyncs instead
// of staying stuck.
const STALE_STOP_STATUSES = new Set([HTTP_NOT_FOUND, HTTP_CONFLICT]);

// End of the planned focus block (ISO), for the heartbeat: while within
// it the server does not close the session for lack of contact.
function plannedEndOf(session: StudySession | null, plan: TimerPlan | null): string | undefined {
  if (!session || !plan) return undefined;
  return new Date(new Date(session.startedAt).getTime() + plan.focusMinutes * 60_000).toISOString();
}

// How often we tell the backend "still here" while a session is running.
// Kept well under StudySessionsService's STALE_SESSION_THRESHOLD_MS
// (10 minutes server-side) so a couple of missed beats - a throttled
// background tab, a brief network blip - never falsely auto-closes a
// session that's genuinely still running.
const HEARTBEAT_INTERVAL_MS = 60 * 1000;

// Lifted out of useStudySession.ts (Focus page) so the active session,
// its elapsed timer, start() and stop() are shared app-wide - GlobalStudyTimer
// (visible on every page) and the Focus page's full widget now read the
// exact same state instead of two independent pollers that could drift
// out of sync with each other.
export function StudySessionProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useAuth();
  const { notify } = useFeedback();

  const [activeSession, setActiveSession] = useState<StudySession | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [timerPlan, setTimerPlan] = useState<TimerPlan | null>(null);
  const [restBreak, setRestBreak] = useState<RestBreak | null>(() => loadBreak());
  const [justStopped, setJustStopped] = useState<StudySession | null>(null);

  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const heartbeatRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // The pagehide listener below is registered once on mount, so a plain
  // closure over `activeSession` would only ever see the value from the
  // render that registered it - a ref kept in sync gives it the latest
  // session instead.
  const activeSessionRef = useRef<StudySession | null>(null);
  useEffect(() => {
    activeSessionRef.current = activeSession;
  }, [activeSession]);
  const timerPlanRef = useRef<TimerPlan | null>(null);
  useEffect(() => {
    timerPlanRef.current = timerPlan;
  }, [timerPlan]);

  const fetchActive = useCallback(async () => {
    try {
      setIsLoading(true);
      setError('');
      const session = await getActiveStudySession();
      setActiveSession(session);
    } catch {
      setError(translateNow('hook.couldNotLoadTheStudySession'));
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Asks the server again which session is active, WITHOUT showing
  // "loading" or error: used so the tabs agree with each other.
  // `notifyIfEnded`: if the session this screen was showing disappeared
  // without the person stopping it here (closed for lack of contact, or on
  // another device), a toast says so instead of the timer just vanishing.
  const syncActive = useCallback(
    async (notifyIfEnded = false) => {
      const previous = activeSessionRef.current;
      try {
        const current = await getActiveStudySession();
        if (previous && previous.id !== current?.id) {
          clearPlan(previous.id);
          if (notifyIfEnded) notify(translateNow('ui.sessionEndedElsewhere'), 'info');
        }
        setActiveSession(current);
      } catch {
        // A background sync failed: the state we already have stays.
      }
    },
    [notify],
  );

  useEffect(() => {
    if (!isAuthenticated) {
      setActiveSession(null);
      setIsLoading(false);
      return;
    }
    void fetchActive();
  }, [isAuthenticated, fetchActive]);

  // Several tabs open: when another one starts or stops the session, this
  // one updates right away; and on returning to this tab (from another one)
  // it asks the server again. Without this, an old tab kept showing a
  // session the other one had already stopped (or did not see the one the
  // other started).
  useEffect(() => {
    if (!isAuthenticated) return;
    const stopListening = onSessionChangedElsewhere(() => void syncActive());
    // On return (e.g. phone unlocked), first a heartbeat with the end of the
    // planned block and only then the sync: if GET /active arrived first, the
    // server would close as "forgotten" a session still within the block.
    const handleVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const session = activeSessionRef.current;
      if (!session) {
        void syncActive(true);
        return;
      }
      void heartbeatStudySession(session.id, plannedEndOf(session, timerPlanRef.current))
        .catch(() => undefined)
        .finally(() => void syncActive(true));
    };
    document.addEventListener('visibilitychange', handleVisible);
    return () => {
      stopListening();
      document.removeEventListener('visibilitychange', handleVisible);
    };
  }, [isAuthenticated, syncActive]);

  // The countdown plan lives in the browser, per session: when switching
  // session (or tab, or reloading) it is read from there again.
  useEffect(() => {
    setTimerPlan(activeSession ? loadPlan(activeSession.id) : null);
  }, [activeSession]);

  // Person activity (for the "are you still studying?" prompt): only while there is a session.
  useEffect(() => {
    if (!isAuthenticated || !activeSession) return;
    return startActivityTracking();
  }, [isAuthenticated, activeSession]);

  // Local timer - recalculated from startedAt on every tick (not a naive
  // increment), so it doesn't drift if the tab sits in the background and
  // the browser throttles setInterval. Same approach the Focus page's own
  // hook used before this state moved here.
  // Direct setInterval on purpose (not useVisibleInterval): the end of the
  // block (TimerEndPrompt) has to be detected with the tab hidden.
  useEffect(() => {
    if (tickRef.current) {
      clearInterval(tickRef.current);
      tickRef.current = null;
    }

    if (!activeSession) {
      setElapsedSeconds(0);
      return;
    }

    const startedAtMs = new Date(activeSession.startedAt).getTime();
    const updateElapsed = () => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000)));
    };
    updateElapsed();
    tickRef.current = setInterval(updateElapsed, 1000);

    return () => {
      if (tickRef.current) clearInterval(tickRef.current);
    };
  }, [activeSession]);

  // Heartbeat - tells the backend this session is still genuinely open.
  // See StudySessionsService.autoCloseIfStale: without this, a session
  // left running with the laptop closed or the browser killed outright
  // would sit "active" until Rodrigo happens to look again, which was the
  // whole original complaint.
  // Also without useVisibleInterval: the heartbeat with the tab hidden is
  // what stops the server from closing a session that is still running.
  useEffect(() => {
    if (heartbeatRef.current) {
      clearInterval(heartbeatRef.current);
      heartbeatRef.current = null;
    }

    if (!activeSession) return;

    const sessionId = activeSession.id;
    const ping = () => {
      const plannedEndAt = plannedEndOf(activeSessionRef.current, timerPlanRef.current);
      void heartbeatStudySession(sessionId, plannedEndAt).catch((error: unknown) => {
        // Best-effort - a missed beat or two doesn't matter, see
        // STALE_SESSION_THRESHOLD_MS on the backend. A 404 is different: the
        // session is no longer active on the server (stopped in another tab or
        // closed for inactivity), so the screen is corrected instead of
        // continuing to show a timer of a session that has already ended.
        if (getHttpStatus(error) === HTTP_NOT_FOUND) void syncActive(true);
      });
    };
    heartbeatRef.current = setInterval(ping, HEARTBEAT_INTERVAL_MS);

    return () => {
      if (heartbeatRef.current) clearInterval(heartbeatRef.current);
    };
  }, [activeSession, syncActive]);

  // No stop on `pagehide`: it also fired on F5, on the service worker
  // automatic reload after a deploy and when following the
  // "Ligar Google Calendar" link, and stopped the ongoing session without
  // warning. A tab closed for good gets no heartbeat and the server closes
  // the session at the last contact
  // (StudySessionsService.autoCloseIfStale), with ~1 minute precision.

  const start = useCallback(
    async (input: StartStudySessionInput, plan: TimerPlan | null = null) => {
      try {
        setIsSubmitting(true);
        setError('');
        const session = await startStudySession(input);
        if (plan) savePlan(session.id, plan);
        // Starting a new block ends the break (if there was one).
        clearBreak();
        setRestBreak(null);
        setActiveSession(session);
        announceSessionChanged();
        return true;
      } catch (err) {
        // Toast too: the inline error only appears in the Focus page widget, and
        // the global pill / end-of-block prompt / break stayed silent.
        const message = getApiMessage(err, translateNow('ui.couldNotStartSession'));
        setError(message);
        notify(message, 'error');
        if (getHttpStatus(err) === HTTP_CONFLICT) void syncActive();
        return false;
      } finally {
        setIsSubmitting(false);
      }
    },
    [notify, syncActive],
  );

  const stop = useCallback(
    async (options: StopStudySessionInput = {}, skipFocusPrompt = false) => {
      if (!activeSession) return false;
      try {
        setIsSubmitting(true);
        setError('');
        const stopped = await stopStudySession(activeSession.id, options);
        clearPlan(activeSession.id);
        setJustStopped(!skipFocusPrompt && stopped.focusRating === null ? stopped : null);
        setActiveSession(null);
        announceSessionChanged();
        return true;
      } catch (err) {
        const message = getApiMessage(err, translateNow('ui.couldNotStopSession'));
        setError(message);
        notify(message, 'error');
        if (STALE_STOP_STATUSES.has(getHttpStatus(err) ?? 0)) void syncActive();
        return false;
      } finally {
        setIsSubmitting(false);
      }
    },
    [activeSession, notify, syncActive],
  );

  const dismissJustStopped = useCallback(() => setJustStopped(null), []);
  const setDistractionCount = useCallback((count: number) => {
    setActiveSession((current) => (current ? { ...current, distractionCount: count } : current));
  }, []);

  const startBreak = useCallback((minutes: number, resume: ResumeSpec | null) => {
    const rest: RestBreak = { endsAt: Date.now() + minutes * 60_000, resume };
    saveBreak(rest);
    setRestBreak(rest);
  }, []);

  const endBreak = useCallback(() => {
    clearBreak();
    setRestBreak(null);
  }, []);

  // Memoized value: only changes when the session state changes, not on
  // every tick. The clock goes in its own context (see
  // study-session-context).
  const sessionValue = useMemo(
    () => ({
      activeSession,
      isLoading,
      isSubmitting,
      error,
      start,
      stop,
      timerPlan,
      restBreak,
      startBreak,
      endBreak,
      justStopped,
      dismissJustStopped,
      setDistractionCount,
    }),
    [activeSession, isLoading, isSubmitting, error, start, stop, timerPlan, restBreak, startBreak, endBreak, justStopped, dismissJustStopped, setDistractionCount],
  );
  const clockValue = useMemo(
    () => ({ elapsedSeconds, remainingSeconds: computeRemaining(elapsedSeconds, timerPlan) }),
    [elapsedSeconds, timerPlan],
  );

  return (
    <StudySessionContext.Provider value={sessionValue}>
      <StudyClockContext.Provider value={clockValue}>{children}</StudyClockContext.Provider>
    </StudySessionContext.Provider>
  );
}
