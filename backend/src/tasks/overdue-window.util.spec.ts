import {
  OVERDUE_CHECKIN_GRACE_DAYS,
  computeCheckedAt,
  computeOverdueWindow,
} from './overdue-window.util';

const DAY_MS = 86_400_000;

describe('computeOverdueWindow', () => {
  it('startOfToday is UTC midnight of today, whatever the time', () => {
    const { startOfToday } = computeOverdueWindow(
      new Date('2026-10-07T23:59:59.999Z'),
    );
    expect(startOfToday.toISOString()).toBe('2026-10-07T00:00:00.000Z');
  });

  it('a task of TODAY (UTC midnight) never enters the question', () => {
    const now = new Date('2026-10-07T09:30:00Z');
    const { overdueCutoff } = computeOverdueWindow(now);
    const dueToday = new Date('2026-10-07T00:00:00Z');
    expect(dueToday.getTime() < overdueCutoff.getTime()).toBe(false);
  });

  it('with the default tolerance, a task of yesterday does not enter yet', () => {
    expect(OVERDUE_CHECKIN_GRACE_DAYS).toBe(1);
    const { overdueCutoff } = computeOverdueWindow(
      new Date('2026-10-07T09:30:00Z'),
    );
    const dueYesterday = new Date('2026-10-06T00:00:00Z');
    expect(dueYesterday.getTime() < overdueCutoff.getTime()).toBe(false);
  });

  it('a task from two days ago already enters', () => {
    const { overdueCutoff } = computeOverdueWindow(
      new Date('2026-10-07T09:30:00Z'),
    );
    const dueTwoDaysAgo = new Date('2026-10-05T00:00:00Z');
    expect(dueTwoDaysAgo.getTime() < overdueCutoff.getTime()).toBe(true);
  });

  it('tolerance 0: a task of yesterday enters right away', () => {
    const { overdueCutoff } = computeOverdueWindow(
      new Date('2026-10-07T09:30:00Z'),
      0,
    );
    const dueYesterday = new Date('2026-10-06T00:00:00Z');
    expect(dueYesterday.getTime() < overdueCutoff.getTime()).toBe(true);
  });

  it('does not change the received date', () => {
    const now = new Date('2026-10-07T09:30:00Z');
    computeOverdueWindow(now);
    expect(now.toISOString()).toBe('2026-10-07T09:30:00.000Z');
  });
});

describe('computeCheckedAt', () => {
  const now = new Date('2026-10-07T09:30:00Z');

  it('no snooze (0) or 1 day: marks now, asks again tomorrow', () => {
    expect(computeCheckedAt(now, 0).getTime()).toBe(now.getTime());
    expect(computeCheckedAt(now, 1).getTime()).toBe(now.getTime());
  });

  it('snoozing 7 days marks now + 6 days', () => {
    expect(computeCheckedAt(now, 7).getTime()).toBe(now.getTime() + 6 * DAY_MS);
  });

  it('the snoozed mark stays out of the question during the snooze', () => {
    const checkedAt = computeCheckedAt(now, 7);
    // Day 6 after: the mark is still >= start of that day, so hidden.
    const day6 = computeOverdueWindow(new Date(now.getTime() + 5 * DAY_MS));
    expect(checkedAt.getTime() < day6.startOfToday.getTime()).toBe(false);
    // Day 8 after: it has passed, asks again.
    const day8 = computeOverdueWindow(new Date(now.getTime() + 8 * DAY_MS));
    expect(checkedAt.getTime() < day8.startOfToday.getTime()).toBe(true);
  });
});
