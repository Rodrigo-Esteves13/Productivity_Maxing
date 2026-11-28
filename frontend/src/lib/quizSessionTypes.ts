// Base types and constants of a quiz session.

import type { QuizResponse } from './quizFormat';

export type QuizMode = 'exam' | 'practice' | 'wrong';
export const QUIZ_MODES: QuizMode[] = ['exam', 'practice', 'wrong'];
export const EXAM_SIZES = [15, 25, 40] as const;
export const PRACTICE_SIZES = [10, 20, 50] as const;
export const NO_MATCH = -1;
export const MS_PER_SECOND = 1000;

export interface SessionItem {
  id: string;
  // Displayed order of the options (choice) or of the right column (match).
  perm: number[];
  response: QuizResponse;
  flagged: boolean;
  // Practice: answer already confirmed (immediate feedback).
  checked: boolean;
  timeMs: number;
  // The student touched this answer (an ordering question already comes filled in).
  touched?: boolean;
}

export interface QuizSession {
  mode: QuizMode;
  items: SessionItem[];
  index: number;
  startedAt: number;
  // Exam: end time (epoch ms). null = untimed.
  deadline: number | null;
  finishedAt: number | null;
  // Active time: long pauses count at most QUIZ_IDLE_GAP_MS (see touchSession).
  activeMs?: number;
  // Last student interaction (epoch ms).
  lastActiveAt?: number;
  // Last sign of life from the page (heartbeat). A large gap = site closed.
  lastSeenAt?: number;
}

export interface QuestionStat {
  seen: number;
  correct: number;
  last: boolean;
  // Tempo ativo somado a responder (ms) e quantas respostas trouxeram tempo.
  timeMs?: number;
  timed?: number;
  // Server clock (epoch ms), 0 = never.
  lastAt?: number;
  wrongAt?: number;
  // Removed from the wrong-answers list by the student; comes back on missing it again.
  dismissed?: boolean;
}
export type QuizStats = Record<string, QuestionStat>;

// Ids come from external files: "toString" must not pick up the inherited value.
export const statOf = (stats: QuizStats, id: string): QuestionStat | undefined => (Object.hasOwn(stats, id) ? stats[id] : undefined);

export interface QuizAttemptSummary {
  at: number;
  mode: QuizMode;
  total: number;
  correct: number;
  durationMs: number;
}
