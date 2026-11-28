import {
  focusWeight,
  resolveFocusedStudyMinutes,
  resolveStudyMinutes,
  sumFocusedSessionMinutes,
  sumSessionMinutes,
} from './session-minutes.util';

const at = (iso: string) => new Date(iso);
const session = (start: string, end: string | null) => ({
  startedAt: at(start),
  endedAt: end ? at(end) : null,
});

describe('resolveStudyMinutes', () => {
  const oneHour = [session('2026-10-01T10:00:00Z', '2026-10-01T11:00:00Z')];

  it('real sessions always win over recalled time', () => {
    expect(resolveStudyMinutes(oneHour, 600)).toBe(60);
  });

  it('without sessions uses the recalled time', () => {
    expect(resolveStudyMinutes([], 480)).toBe(480);
  });

  it('a still open session does not count and falls back to recalled', () => {
    expect(
      resolveStudyMinutes([session('2026-10-01T10:00:00Z', null)], 90),
    ).toBe(90);
  });

  it('with nothing returns 0 (null, undefined and 0 do not count)', () => {
    expect(resolveStudyMinutes([], null)).toBe(0);
    expect(resolveStudyMinutes([], undefined)).toBe(0);
    expect(resolveStudyMinutes([], 0)).toBe(0);
  });

  it('sumSessionMinutes still adds up only finished sessions', () => {
    expect(
      sumSessionMinutes([
        ...oneHour,
        session('2026-10-02T10:00:00Z', '2026-10-02T10:30:00Z'),
        session('2026-10-03T10:00:00Z', null),
      ]),
    ).toBe(90);
  });
});

describe('focusWeight', () => {
  it('without a rating (null/undefined) weighs in full', () => {
    expect(focusWeight(null)).toBe(1);
    expect(focusWeight(undefined)).toBe(1);
  });

  it('low ratings discount, 4 and 5 count in full', () => {
    expect(focusWeight(1)).toBe(0.5);
    expect(focusWeight(2)).toBe(0.7);
    expect(focusWeight(3)).toBe(0.85);
    expect(focusWeight(4)).toBe(1);
    expect(focusWeight(5)).toBe(1);
  });

  it('out of range rating does not break or invent a weight', () => {
    expect(focusWeight(0)).toBe(1);
    expect(focusWeight(9)).toBe(1);
  });
});

describe('sumFocusedSessionMinutes / resolveFocusedStudyMinutes', () => {
  const rated = (
    start: string,
    end: string | null,
    focusRating: number | null,
  ) => ({
    startedAt: at(start),
    endedAt: end ? at(end) : null,
    focusRating,
  });

  it('one hour with focus 1 counts 30 minutes', () => {
    expect(
      sumFocusedSessionMinutes([
        rated('2026-10-01T10:00:00Z', '2026-10-01T11:00:00Z', 1),
      ]),
    ).toBe(30);
  });

  it('mixes sessions with and without a rating', () => {
    expect(
      sumFocusedSessionMinutes([
        rated('2026-10-01T10:00:00Z', '2026-10-01T11:00:00Z', 5), // 60
        rated('2026-10-01T12:00:00Z', '2026-10-01T13:00:00Z', null), // 60
        rated('2026-10-01T14:00:00Z', '2026-10-01T15:00:00Z', 2), // 42
      ]),
    ).toBe(162);
  });

  it('an open session does not count', () => {
    expect(
      sumFocusedSessionMinutes([rated('2026-10-01T10:00:00Z', null, 5)]),
    ).toBe(0);
  });

  it('real sessions win over recalled time, even when weighted', () => {
    expect(
      resolveFocusedStudyMinutes(
        [rated('2026-10-01T10:00:00Z', '2026-10-01T11:00:00Z', 1)],
        600,
      ),
    ).toBe(30);
  });

  it('without sessions uses the recalled time unweighted', () => {
    expect(resolveFocusedStudyMinutes([], 480)).toBe(480);
    expect(resolveFocusedStudyMinutes([], null)).toBe(0);
  });

  it('with no rating on any session gives the same as clock time', () => {
    const sessions = [
      rated('2026-10-01T10:00:00Z', '2026-10-01T11:30:00Z', null),
    ];
    expect(sumFocusedSessionMinutes(sessions)).toBe(
      sumSessionMinutes(sessions),
    );
  });
});
