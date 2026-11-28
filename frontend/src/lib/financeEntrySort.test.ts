import { describe, expect, it } from 'vitest';
import type { FinanceOccurrence } from '../api/financeService';
import { DEFAULT_FINANCE_SORT, sortOccurrences, type FinanceEntrySort } from './financeEntrySort';
import { intakeWindows, INTAKE_WINDOW_DAYS, MAX_INTAKE_HISTORY_DAYS } from './intakeWindows';

const row = (entryId: string, date: string, amountCents: number, category: string) =>
  ({ entryId, date, amountCents, category }) as FinanceOccurrence;

const rows = [row('a', '2026-11-02', 500, 'FOOD'), row('b', '2026-11-10', 100, 'CAFE'), row('c', '2026-11-05', 900, 'CAFE')];
const ids = (sort: FinanceEntrySort) => sortOccurrences(rows, sort, (c) => c, 'en').map((r) => r.entryId);

describe('sortOccurrences', () => {
  it('shows the newest first by default and does not change the input', () => {
    expect(ids(DEFAULT_FINANCE_SORT)).toEqual(['b', 'c', 'a']);
    expect(rows.map((r) => r.entryId)).toEqual(['a', 'b', 'c']);
  });

  it('sorts by amount in both directions', () => {
    expect(ids({ field: 'amount', direction: 'asc' })).toEqual(['b', 'a', 'c']);
    expect(ids({ field: 'amount', direction: 'desc' })).toEqual(['c', 'a', 'b']);
  });

  it('breaks category ties with the newest date', () => {
    expect(ids({ field: 'category', direction: 'asc' })).toEqual(['b', 'c', 'a']);
  });
});

describe('intakeWindows', () => {
  it('uses one request for a short range', () => {
    expect(intakeWindows('2026-11-28', 7)).toEqual([{ from: '2026-11-22', to: '2026-11-28' }]);
  });

  it('covers a long range without gaps or windows over the backend limit', () => {
    const windows = intakeWindows('2026-11-28', MAX_INTAKE_HISTORY_DAYS);
    const days = windows.map((w) => (Date.parse(w.to) - Date.parse(w.from)) / 86_400_000 + 1);
    expect(Math.max(...days)).toBe(INTAKE_WINDOW_DAYS);
    expect(days.reduce((a, b) => a + b, 0)).toBe(MAX_INTAKE_HISTORY_DAYS);
    expect(Date.parse(windows[0].from) - Date.parse(windows[1].to)).toBe(86_400_000);
  });
});
