import {
  appendAttempt,
  readAttemptLog,
  subtractAttempt,
  type LoggedAttempt,
} from './quiz-attempt-log';
import type { QuizStats } from './quizzes.service';
import {
  QUIZ_ATTEMPT_LOG_KEY,
  QUIZ_LOG_MAX_ANSWERS,
  QUIZ_QUESTION_ID,
} from './quizzes.constants';

// quizzes.service only comes in as a type.
const first: LoggedAttempt = { id: 'a1', at: 100, a: [['q1', 0, 500]] };
const second: LoggedAttempt = {
  id: 'a2',
  at: 200,
  a: [
    ['q1', 1, 300],
    ['q2', 1, -1],
  ],
};

const stats = (): QuizStats => ({
  q1: {
    seen: 2,
    correct: 1,
    last: true,
    timeMs: 800,
    timed: 2,
    lastAt: 200,
    wrongAt: 100,
    dismissed: false,
  },
  q2: {
    seen: 1,
    correct: 1,
    last: true,
    timeMs: 0,
    timed: 0,
    lastAt: 200,
    wrongAt: 0,
    dismissed: false,
  },
});

describe('quiz attempt log', () => {
  it('the log key is never a valid question id', () => {
    expect(QUIZ_QUESTION_ID.test(QUIZ_ATTEMPT_LOG_KEY)).toBe(false);
  });

  it('deleting the most recent restores the state of the previous one', () => {
    const s = stats();
    subtractAttempt(s, second, [first]);
    expect(s.q1).toMatchObject({
      seen: 1,
      correct: 0,
      last: false,
      timeMs: 500,
      timed: 1,
      lastAt: 100,
      wrongAt: 100,
    });
    expect(s.q2).toBeUndefined();
  });

  it('deleting the only wrong one clears wrongAt and keeps the last answer', () => {
    const s = stats();
    subtractAttempt(s, first, [second]);
    expect(s.q1).toMatchObject({
      seen: 1,
      correct: 1,
      last: true,
      lastAt: 200,
      wrongAt: 0,
    });
  });

  it('trims the oldest attempts when exceeding the answer limit', () => {
    const big = (id: string, n: number): LoggedAttempt => ({
      id,
      at: 1,
      a: Array.from({ length: n }, () => ['q1', 1, -1]),
    });
    const log = appendAttempt(
      [big('old', QUIZ_LOG_MAX_ANSWERS - 1), big('mid', 1)],
      big('new', 1),
    );
    expect(log.map((e) => e.id)).toEqual(['mid', 'new']);
  });

  it('removes from the log the attempts that left the history', () => {
    expect(appendAttempt([first], second, ['a1'])).toEqual([second]);
  });

  it('ignores junk stored in the Json', () => {
    expect(
      readAttemptLog({
        [QUIZ_ATTEMPT_LOG_KEY]: [
          null,
          { id: 1 },
          { id: 'x', at: 5, a: [['q1', 2, 0], ['q1', 1, 0], 'z'] },
        ],
      }),
    ).toEqual([{ id: 'x', at: 5, a: [['q1', 1, 0]] }]);
    expect(readAttemptLog([])).toEqual([]);
  });
});
