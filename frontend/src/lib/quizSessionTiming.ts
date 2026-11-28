// Active time and classification of an attempt.

import type { Quiz, QuizQuestion } from './quizFormat';
import { type QuizMode, MS_PER_SECOND, type SessionItem, type QuizSession } from './quizSessionTypes';
import { isAnswered } from './quizGrading';

// -------------------------------------------------------------------------
// Smart history. Contract used by QuizRunner, QuizDetail and the backend
// (QuizAttempt.planned):
// - touchSession on each interaction: adds the time since the last one, at most
//   QUIZ_IDLE_GAP_MS (10 min idle on a question counts as 2 min).
// - heartbeatSession every QUIZ_HEARTBEAT_MS while the page is open.
// - resumeSession when reopening the attempt: if the page was closed
//   (gap > QUIZ_HEARTBEAT_GRACE_MS), the exam clock stays stopped for that time.
// - classifyAttempt at the end: 'discard' (too short or no answers, not saved),
//   'partial' (only the answered ones count) or 'complete' (blank counts as wrong).
// -------------------------------------------------------------------------
export const QUIZ_IDLE_GAP_MS = 2 * 60 * MS_PER_SECOND;
export const QUIZ_HEARTBEAT_MS = 5 * MS_PER_SECOND;
export const QUIZ_HEARTBEAT_GRACE_MS = 20 * MS_PER_SECOND;
export const QUIZ_MIN_ATTEMPT_MS = 15 * MS_PER_SECOND;
export const QUIZ_MIN_ANSWERED = 1;

export type AttemptOutcome = 'complete' | 'partial' | 'discard';

// The time since the last interaction goes to the open question (session.index):
// changing question must call this before changing the index.
export function touchSession(session: QuizSession, now: number = Date.now()): QuizSession {
  const last = session.lastActiveAt ?? session.startedAt;
  const gap = Math.max(0, Math.min(now - last, QUIZ_IDLE_GAP_MS));
  const items = gap === 0 ? session.items : session.items.map((it, i) => (i === session.index ? { ...it, timeMs: it.timeMs + gap } : it));
  return { ...session, items, activeMs: (session.activeMs ?? 0) + gap, lastActiveAt: now, lastSeenAt: now };
}

export const heartbeatSession = (session: QuizSession, now: number = Date.now()): QuizSession => ({ ...session, lastSeenAt: now });

export function resumeSession(session: QuizSession, now: number = Date.now()): QuizSession {
  const seen = session.lastSeenAt ?? session.lastActiveAt ?? now;
  const away = now - seen;
  if (away <= QUIZ_HEARTBEAT_GRACE_MS) return session;
  // Page closed: the exam spends no time, and the pause does not count as active.
  return {
    ...session,
    deadline: session.deadline === null ? null : session.deadline + away,
    lastActiveAt: now,
    lastSeenAt: now,
  };
}

// Truly answered: confirmed in practice; touched and complete in the exam.
export function wasAnswered(question: QuizQuestion, item: SessionItem, mode: QuizMode): boolean {
  if (mode !== 'exam') return item.checked;
  return (item.touched ?? false) && isAnswered(question, item.response);
}

export interface AttemptClassification {
  outcome: AttemptOutcome;
  answeredIds: string[];
  activeMs: number;
  planned: number;
}

// countBlanks: the student chose to finish with blanks counting as wrong
// (otherwise a half-done attempt only counts the answered ones, with the time used).
export function classifyAttempt(quiz: Quiz, session: QuizSession, now: number = Date.now(), countBlanks = false): AttemptClassification {
  const byId = new Map(quiz.questions.map((q) => [q.id, q]));
  const answeredIds = session.items.flatMap((item) => {
    const q = byId.get(item.id);
    return q && wasAnswered(q, item, session.mode) ? [item.id] : [];
  });
  const activeMs = touchSession(session, now).activeMs ?? 0;
  const planned = session.items.length;
  if (answeredIds.length < QUIZ_MIN_ANSWERED || activeMs < QUIZ_MIN_ATTEMPT_MS) return { outcome: 'discard', answeredIds, activeMs, planned };
  // Exam that ran out of time with the student present: everything counts (blank = wrong).
  const lastActive = session.lastActiveAt ?? session.startedAt;
  const timedOutWhileActive = session.deadline !== null && now >= session.deadline && session.deadline - lastActive <= QUIZ_IDLE_GAP_MS;
  const outcome = answeredIds.length === planned || timedOutWhileActive || countBlanks ? 'complete' : 'partial';
  return { outcome, answeredIds, activeMs, planned };
}

// Partial attempt: only answered questions go into the score and the history.
export function answeredOnly(session: QuizSession, answeredIds: readonly string[]): QuizSession {
  const keep = new Set(answeredIds);
  return { ...session, items: session.items.filter((item) => keep.has(item.id)) };
}
