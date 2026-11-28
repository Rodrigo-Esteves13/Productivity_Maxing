import { describe, expect, it } from 'vitest';
import { canReviewOnTime, onTimeQuestions } from './onTimeQuestion';
import { wasCompletedOnTime } from '../utils/deadlineCompliance';
import type { Task } from '../types/models';

const NOW = new Date('2026-11-05T10:00:00.000Z');

function task(overrides: Partial<Task>): Task {
  return {
    date: '2026-11-04T00:00:00.000Z',
    dateCertainty: 'EXACT',
    submissionDate: null,
    academicTypeIsEvent: false,
    progressStatus: 'COMPLETED',
    completedAt: '2026-11-05T10:00:00.000Z',
    ...overrides,
  } as unknown as Task;
}

describe('onTimeQuestions', () => {
  it('asks when completed after the deadline', () => {
    expect(onTimeQuestions(task({}), NOW)).toEqual(['main']);
  });

  it('does not ask within the deadline, nor for tests or unscheduled dates', () => {
    expect(onTimeQuestions(task({ date: '2026-11-06T00:00:00.000Z' }), NOW)).toEqual([]);
    expect(onTimeQuestions(task({ academicTypeIsEvent: true }), NOW)).toEqual([]);
    expect(onTimeQuestions(task({ dateCertainty: 'UNKNOWN' }), NOW)).toEqual([]);
  });

  it('in a two phase work asks about the submission and the presentation', () => {
    const twoPhase = task({ submissionDate: '2026-11-02T00:00:00.000Z' });
    expect(onTimeQuestions(twoPhase, NOW)).toEqual(['submission', 'main']);
    // Presentation still to come: only the submission.
    expect(
      onTimeQuestions({ ...twoPhase, date: '2026-11-09T00:00:00.000Z' }, NOW),
    ).toEqual(['submission']);
  });
});

describe('wasCompletedOnTime with the answer of the person', () => {
  it('"yes, on time" wins over the completedAt calculation', () => {
    expect(wasCompletedOnTime(task({}))).toBe(false);
    expect(wasCompletedOnTime(task({ onTime: true }))).toBe(true);
  });

  it('late submission counts as late', () => {
    expect(wasCompletedOnTime(task({ onTime: true, submissionOnTime: false }))).toBe(false);
  });
});

describe('canReviewOnTime', () => {
  it('allows answering on a task completed late or already answered', () => {
    expect(canReviewOnTime(task({}), NOW)).toBe(true);
    expect(canReviewOnTime(task({ onTime: true }), NOW)).toBe(true);
  });

  it('does not show if finished on time, if not completed or for a test', () => {
    expect(canReviewOnTime(task({ completedAt: '2026-11-03T10:00:00.000Z' }), NOW)).toBe(false);
    expect(canReviewOnTime(task({ progressStatus: 'ON_TRACK' }), NOW)).toBe(false);
    expect(canReviewOnTime(task({ academicTypeIsEvent: true }), NOW)).toBe(false);
  });
});
