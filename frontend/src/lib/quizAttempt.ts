import type { Quiz } from './quizFormat';
import { answeredOnly, classifyAttempt, scoreSession, touchSession, type QuizSession } from './quizSession';

// Grades the attempt; null if the stored session blows up the grading.
export function judgeAttempt(quiz: Quiz, session: QuizSession, now: number, countBlanks = false) {
  try {
    // The time up to now goes to the open question before grading.
    const touched = touchSession(session, now);
    const verdict = classifyAttempt(quiz, touched, now, countBlanks);
    const done = { ...touched, finishedAt: now, activeMs: verdict.activeMs };
    const counted = verdict.outcome === 'partial' ? answeredOnly(done, verdict.answeredIds) : done;
    return { verdict, done, counted, result: scoreSession(quiz, counted) };
  } catch {
    return null;
  }
}
