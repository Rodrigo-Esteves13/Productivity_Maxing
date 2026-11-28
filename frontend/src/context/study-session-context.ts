import { createContext } from 'react';
import type { StudySession } from '../types/models';
import type { StartStudySessionInput, StopStudySessionInput } from '../api/studySessionsService';
import type { ResumeSpec, RestBreak, TimerPlan } from '../lib/focusTimer';

// Session state that changes rarely (start, stop, breaks). The clock
// that changes every second lives apart in StudyClockContext: before,
// everything was in the same value and, with a session running, ALL
// consumers (history, Focus cards, warnings) re-rendered once per second.
export interface ActiveStudySessionContextType {
  activeSession: StudySession | null;
  isLoading: boolean;
  isSubmitting: boolean;
  error: string;
  // Return true if it went well, so the caller only clears the form in that case.
  start: (input: StartStudySessionInput, plan?: TimerPlan | null) => Promise<boolean>;
  // `skipFocusPrompt`: whoever already asked for focus (stop panel) does
  // not want the global prompt.
  stop: (options?: StopStudySessionInput, skipFocusPrompt?: boolean) => Promise<boolean>;
  // Contagem decrescente desta sessao (null = cronometro livre).
  timerPlan: TimerPlan | null;
  // Break running between two blocks (null = none).
  restBreak: RestBreak | null;
  startBreak: (minutes: number, resume: ResumeSpec | null) => void;
  endBreak: () => void;
  // Last session stopped WITHOUT rated focus: the global prompt asks for
  // the focus. null = nothing to rate.
  justStopped: StudySession | null;
  dismissJustStopped: () => void;
  // Stores in the active session the distraction total returned by the
  // backend, so the counter does not go back when the widget is remounted
  // (switching pages).
  setDistractionCount: (count: number) => void;
}

export const StudySessionContext = createContext<
  ActiveStudySessionContextType | undefined
>(undefined);

// Only the clock: this is read (useStudyClock) only by whoever shows the seconds.
export interface StudyClockContextType {
  elapsedSeconds: number;
  // Seconds left in the block (null = free timer).
  remainingSeconds: number | null;
}

export const StudyClockContext = createContext<StudyClockContextType>({ elapsedSeconds: 0, remainingSeconds: null });
