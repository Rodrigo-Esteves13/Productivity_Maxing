import {
  MIN_FOCUS_SAMPLES,
  fitFocusEffect,
  fitInterestEffect,
  type FocusSample,
} from './focus-effect.util';

// Deterministic noise (no Math.random) so the tests are not flaky.
const noise = (i: number, amplitude: number) =>
  Math.sin(i * 12.9898) * amplitude;

function build(
  count: number,
  focusOf: (i: number) => number,
  gradeOf: (focus: number, minutes: number, i: number) => number,
): FocusSample[] {
  return Array.from({ length: count }, (_, i) => {
    const minutes = 120 + ((i * 47) % 300);
    const focus = focusOf(i);
    return { minutes, focus, fraction: gradeOf(focus, minutes, i) };
  });
}

describe('fitFocusEffect', () => {
  it('asks for more data when there are few tasks', () => {
    const samples = build(
      MIN_FOCUS_SAMPLES - 1,
      (i) => 1 + (i % 5),
      () => 0.5,
    );
    expect(fitFocusEffect(samples).kind).toBe('not_enough_data');
  });

  it('measures nothing if focus was always the same', () => {
    const samples = build(
      12,
      () => 4,
      (_f, _m, i) => 0.5 + noise(i, 0.05),
    );
    expect(fitFocusEffect(samples).kind).toBe('no_variation');
  });

  it('detects a clear effect of focus on the grade', () => {
    const samples = build(
      16,
      (i) => 1 + ((i * 3) % 5),
      (focus, _m, i) => 0.3 + 0.08 * focus + noise(i, 0.01),
    );
    const outcome = fitFocusEffect(samples);
    expect(outcome.kind).toBe('clear');
    if (outcome.kind === 'clear') {
      expect(outcome.effect).toBeGreaterThan(0.05);
      expect(outcome.low).toBeGreaterThan(0);
    }
  });

  it('says inconclusive when grades do not follow focus', () => {
    const samples = build(
      10,
      (i) => 1 + ((i * 3) % 5),
      (_f, _m, i) => 0.55 + noise(i, 0.2),
    );
    expect(fitFocusEffect(samples).kind).toBe('inconclusive');
  });

  it('ignores invalid samples (focus outside 1..5, irrelevant time)', () => {
    const valid = build(
      10,
      (i) => 1 + ((i * 3) % 5),
      (f) => 0.3 + 0.08 * f,
    );
    const junk: FocusSample[] = [
      { minutes: 5, focus: 3, fraction: 0.5 },
      { minutes: 100, focus: 9, fraction: 0.5 },
      { minutes: 100, focus: 3, fraction: 2 },
    ];
    expect(fitFocusEffect([...valid, ...junk]).sampleSize).toBe(10);
  });
});

// 6 courses with different interest, 3 tasks each.
function buildByArea(
  gradeOf: (focus: number, interest: number, i: number) => number,
): FocusSample[] {
  const interests = [1, 2, 3, 4, 5, 3];
  return Array.from({ length: 18 }, (_, i) => {
    const areaIndex = i % interests.length;
    const interest = interests[areaIndex];
    const focus = 1 + ((i * 2) % 5);
    return {
      minutes: 120 + ((i * 47) % 300),
      focus,
      interest,
      areaId: `area-${areaIndex}`,
      fraction: gradeOf(focus, interest, i),
    };
  });
}

describe('fitInterestEffect', () => {
  it('asks for more courses when only 3 have interest', () => {
    const samples = buildByArea(() => 0.5).filter((s) =>
      ['area-0', 'area-1', 'area-2'].includes(s.areaId ?? ''),
    );
    expect(fitInterestEffect(samples).kind).toBe('not_enough_data');
  });

  it('ignores tasks without rated interest', () => {
    const samples = buildByArea(() => 0.5).map((s) => {
      const rest: FocusSample = { ...s };
      delete rest.interest;
      return rest;
    });
    expect(fitInterestEffect(samples).kind).toBe('not_enough_data');
  });

  it('detects the effect of interest at equal focus', () => {
    const samples = buildByArea(
      (focus, interest, i) =>
        0.2 + 0.03 * focus + 0.1 * interest + noise(i, 0.005),
    );
    const outcome = fitInterestEffect(samples);
    expect(outcome.kind).toBe('clear');
    if (outcome.kind === 'clear') expect(outcome.effect).toBeCloseTo(0.1, 1);
  });

  it('says inconclusive if grades do not depend on interest', () => {
    const samples = buildByArea((_f, _int, i) => 0.55 + noise(i, 0.2));
    expect(fitInterestEffect(samples).kind).toBe('inconclusive');
  });
});
