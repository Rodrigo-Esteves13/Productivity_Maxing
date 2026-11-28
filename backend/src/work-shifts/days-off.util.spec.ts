import { isDayOff } from './days-off.util';

describe('isDayOff', () => {
  it('is a day off when the day is in the list', () => {
    expect(isDayOff([0, 6], 6)).toBe(true);
    expect(isDayOff([0, 6], 0)).toBe(true);
  });

  it('is not a day off outside the list', () => {
    expect(isDayOff([0, 6], 3)).toBe(false);
  });

  it('without a list or a day (one-off shift) it is never a day off', () => {
    expect(isDayOff(undefined, 1)).toBe(false);
    expect(isDayOff(null, 1)).toBe(false);
    expect(isDayOff([1], null)).toBe(false);
    expect(isDayOff([], 1)).toBe(false);
  });
});
