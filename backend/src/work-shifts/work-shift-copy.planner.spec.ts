import { parseDateKey } from '../common/date-key.util';
import {
  planWeekCopy,
  shiftIdentity,
  ShiftDraft,
  ShiftSource,
} from './work-shift-copy.planner';

const FROM = parseDateKey('2026-09-28'); // segunda
const TO = parseDateKey('2026-10-05'); // segunda seguinte
const CONTEXT = { fromWeekStart: FROM, toWeekStart: TO };

function source(dateKey: string, overrides: Partial<ShiftSource> = {}) {
  return {
    commitmentId: 'job',
    label: null,
    bufferMinutes: 20,
    date: parseDateKey(dateKey),
    startMinutes: 540,
    endMinutes: 1020,
    address: null,
    commuteMode: null,
    ...overrides,
  } satisfies ShiftSource;
}

describe('planWeekCopy', () => {
  it('one-off: shifts each shift by exactly 7 days', () => {
    const plan = planWeekCopy(
      'one-off',
      [source('2026-09-28'), source('2026-10-02')],
      [],
      CONTEXT,
    );
    expect(plan.toCreate.map((d) => d.dateKey)).toEqual([
      '2026-10-05',
      '2026-10-09',
    ]);
    expect(plan.toCreate.every((d) => d.dayOfWeek === null)).toBe(true);
  });

  it('fixed: uses the weekday and stores no date', () => {
    const plan = planWeekCopy('fixed', [source('2026-10-02')], [], CONTEXT);
    expect(plan.toCreate[0]).toMatchObject({ dayOfWeek: 5, dateKey: null });
  });

  it('skips duplicates already in the destination', () => {
    const existing: ShiftDraft[] = [
      {
        commitmentId: 'job',
        label: null,
        bufferMinutes: 20,
        dayOfWeek: null,
        dateKey: '2026-10-05',
        startMinutes: 540,
        endMinutes: 1020,
        address: null,
        commuteMode: null,
      },
    ];
    const plan = planWeekCopy(
      'one-off',
      [source('2026-09-28'), source('2026-09-29')],
      existing,
      CONTEXT,
    );
    expect(plan.skipped).toBe(1);
    expect(plan.toCreate).toHaveLength(1);
    expect(plan.toCreate[0].dateKey).toBe('2026-10-06');
  });

  it('fixed: two identical one-off shifts in different weeks do not duplicate', () => {
    // Same Monday, same location and hours, repeated in the source.
    const plan = planWeekCopy(
      'fixed',
      [source('2026-09-28'), source('2026-09-28')],
      [],
      CONTEXT,
    );
    expect(plan.toCreate).toHaveLength(1);
    expect(plan.skipped).toBe(1);
  });

  it('copying twice is idempotent', () => {
    const first = planWeekCopy('one-off', [source('2026-09-28')], [], CONTEXT);
    const second = planWeekCopy(
      'one-off',
      [source('2026-09-28')],
      first.toCreate,
      CONTEXT,
    );
    expect(second.toCreate).toHaveLength(0);
    expect(second.skipped).toBe(1);
  });

  it('identity distinguishes different hours', () => {
    const a = planWeekCopy('fixed', [source('2026-09-28')], [], CONTEXT)
      .toCreate[0];
    const b = { ...a, endMinutes: a.endMinutes + 60 };
    expect(shiftIdentity(a)).not.toBe(shiftIdentity(b));
  });
});

describe('planWeekCopy with fixed days off', () => {
  const OFF_FRIDAY = new Map([['job', [5]]]);

  it('fixed: skips the day that is a location day off and counts it separately', () => {
    const plan = planWeekCopy(
      'fixed',
      [source('2026-10-02'), source('2026-09-30')],
      [],
      CONTEXT,
      OFF_FRIDAY,
    );
    expect(plan.toCreate.map((d) => d.dayOfWeek)).toEqual([3]);
    expect(plan.dayOffSkipped).toBe(1);
    expect(plan.skipped).toBe(0);
  });

  it('one-off: skips the destination date that falls on a day off', () => {
    const plan = planWeekCopy(
      'one-off',
      [source('2026-10-02')],
      [],
      CONTEXT,
      OFF_FRIDAY,
    );
    expect(plan.toCreate).toHaveLength(0);
    expect(plan.dayOffSkipped).toBe(1);
  });

  it('shifts of another location or standalone ones are not affected', () => {
    const plan = planWeekCopy(
      'fixed',
      [
        source('2026-10-02', { commitmentId: 'gym' }),
        source('2026-10-02', { commitmentId: null, label: 'extra' }),
      ],
      [],
      CONTEXT,
      OFF_FRIDAY,
    );
    expect(plan.toCreate).toHaveLength(2);
    expect(plan.dayOffSkipped).toBe(0);
  });
});
