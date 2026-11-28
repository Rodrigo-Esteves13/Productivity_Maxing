import type { Prisma } from '@prisma/client';
import type { QuizStats } from './quizzes.service';
import {
  QUIZ_ATTEMPT_LOG_KEY,
  QUIZ_LOG_MAX_ANSWERS,
} from './quizzes.constants';

// Answers of each recent attempt, stored inside Quiz.stats (no new
// column) so they can be subtracted when the attempt is deleted. The key
// has an "@", which is never valid in a question id. Old attempts (or
// ones already past the limit) are not here: deleting them does not touch the statistics.

/** [question id, correct (1/0), time in ms or -1 if not provided]. */
export type LoggedAnswer = [string, 0 | 1, number];

export interface LoggedAttempt {
  id: string;
  /** Server epoch ms: the same value that went into lastAt/wrongAt. */
  at: number;
  a: LoggedAnswer[];
}

export const NO_TIME = -1;

const isAnswer = (v: unknown): v is LoggedAnswer =>
  Array.isArray(v) &&
  typeof v[0] === 'string' &&
  (v[1] === 0 || v[1] === 1) &&
  Number.isSafeInteger(v[2]) &&
  (v[2] as number) >= NO_TIME;

/** Reads the log without trusting the Json shape: whatever does not match is dropped. */
export function readAttemptLog(raw: Prisma.JsonValue): LoggedAttempt[] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
  const log: unknown = (raw as Record<string, unknown>)[QUIZ_ATTEMPT_LOG_KEY];
  if (!Array.isArray(log)) return [];
  return log.flatMap((entry: unknown) => {
    if (!entry || typeof entry !== 'object') return [];
    const { id, at, a } = entry as Record<string, unknown>;
    if (typeof id !== 'string' || !Number.isSafeInteger(at)) return [];
    if (!Array.isArray(a)) return [];
    return [{ id, at: at as number, a: a.filter(isAnswer) }];
  });
}

/**
 * Adds an attempt (the most recent goes at the end) and trims the oldest until
 * the total of answers fits the limit. `dropped` are attempts that left the
 * history.
 */
export function appendAttempt(
  log: LoggedAttempt[],
  entry: LoggedAttempt,
  dropped: readonly string[] = [],
): LoggedAttempt[] {
  const gone = new Set(dropped);
  const next = [...log.filter((e) => !gone.has(e.id)), entry];
  let total = next.reduce((sum, e) => sum + e.a.length, 0);
  while (next.length > 0 && total > QUIZ_LOG_MAX_ANSWERS) {
    total -= next.shift()!.a.length;
  }
  return next;
}

// Most recent recorded answer to a question (optionally only wrong ones).
function latestAnswer(
  log: readonly LoggedAttempt[],
  questionId: string,
  onlyWrong = false,
): { at: number; correct: boolean } | null {
  for (let i = log.length - 1; i >= 0; i -= 1) {
    for (let j = log[i].a.length - 1; j >= 0; j -= 1) {
      const [id, correct] = log[i].a[j];
      if (id !== questionId || (onlyWrong && correct === 1)) continue;
      return { at: log[i].at, correct: correct === 1 };
    }
  }
  return null;
}

/**
 * Subtracts the answers of `removed` from `stats` (changed in place).
 * `remaining` is the log without that attempt, from oldest to newest.
 */
export function subtractAttempt(
  stats: QuizStats,
  removed: LoggedAttempt,
  remaining: readonly LoggedAttempt[],
): void {
  for (const questionId of new Set(removed.a.map(([id]) => id))) {
    if (!Object.hasOwn(stats, questionId)) continue;
    const stat = stats[questionId];
    const answers = removed.a.filter(([id]) => id === questionId);
    const timed = answers.filter(([, , ms]) => ms !== NO_TIME);
    stat.seen = Math.max(0, stat.seen - answers.length);
    if (stat.seen === 0) {
      delete stats[questionId];
      continue;
    }
    const right = answers.filter(([, correct]) => correct === 1).length;
    stat.correct = Math.max(0, Math.min(stat.seen, stat.correct - right));
    stat.timed = Math.max(0, stat.timed - timed.length);
    stat.timeMs = Math.max(
      0,
      stat.timeMs - timed.reduce((sum, [, , ms]) => sum + ms, 0),
    );
    if (stat.lastAt === removed.at) {
      const latest = latestAnswer(remaining, questionId);
      if (latest) {
        stat.last = latest.correct;
        stat.lastAt = latest.at;
      } else if (stat.correct === stat.seen) {
        stat.last = true;
      } else if (stat.correct === 0) {
        stat.last = false;
      }
    }
    if (stat.wrongAt === removed.at) {
      const wrong = latestAnswer(remaining, questionId, true);
      if (wrong) stat.wrongAt = wrong.at;
      else if (stat.correct === stat.seen) stat.wrongAt = 0;
    }
  }
}
