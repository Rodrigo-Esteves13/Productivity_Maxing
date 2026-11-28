import { describe, expect, it } from 'vitest';
import { ptHolidayKeysBetween, ptHolidayOn, ptHolidaysOfYear } from './ptHolidays';

// Same cases as the backend test (common/pt-holidays.util.spec.ts).
describe('ptHolidays', () => {
  it('has the 13 national holidays', () => {
    expect(ptHolidaysOfYear(2026)).toHaveLength(13);
  });

  it('computes the movable holidays from Easter', () => {
    expect(ptHolidayOn('2026-04-03')?.key).toBe('goodFriday');
    expect(ptHolidayOn('2026-06-04')?.key).toBe('corpusChristi');
    expect(ptHolidayOn('2027-03-28')?.key).toBe('easter');
    expect(ptHolidayOn('2026-06-05')).toBeUndefined();
  });

  it('filters by range, even across years', () => {
    expect([...ptHolidayKeysBetween('2026-12-20', '2027-01-05')]).toEqual(['2026-12-25', '2027-01-01']);
  });
});
