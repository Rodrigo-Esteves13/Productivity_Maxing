import { describe, expect, it } from 'vitest';
import { wasCompletedOnTime } from './deadlineCompliance';
import type { Task } from '../types/models';

function makeTask(overrides: Partial<Task>): Task {
  return {
    progressStatus: 'COMPLETED',
    date: '2026-10-06T00:00:00.000Z',
    completedAt: '2026-10-07T09:00:00.000Z',
    academicTypeIsEvent: false,
    ...overrides,
  } as unknown as Task;
}

describe('wasCompletedOnTime', () => {
  it('a hand-in marked as done after the day counts as late', () => {
    expect(wasCompletedOnTime(makeTask({}))).toBe(false);
  });

  it('a test (event) marked as done the next day counts as on time', () => {
    expect(wasCompletedOnTime(makeTask({ academicTypeIsEvent: true }))).toBe(true);
  });

  it('an event without completedAt also counts as on time', () => {
    expect(
      wasCompletedOnTime(makeTask({ academicTypeIsEvent: true, completedAt: null })),
    ).toBe(true);
  });

  it('a hand-in finished during the day itself (date only) is on time', () => {
    expect(
      wasCompletedOnTime(makeTask({ completedAt: '2026-10-06T18:00:00.000Z' })),
    ).toBe(true);
  });

  it('unfinished tasks have no verdict', () => {
    expect(wasCompletedOnTime(makeTask({ progressStatus: 'ON_TRACK' }))).toBeNull();
    expect(
      wasCompletedOnTime(makeTask({ progressStatus: 'ON_TRACK', academicTypeIsEvent: true })),
    ).toBeNull();
  });

  it('a completed hand-in without completedAt has no verdict', () => {
    expect(wasCompletedOnTime(makeTask({ completedAt: null }))).toBeNull();
  });
});
