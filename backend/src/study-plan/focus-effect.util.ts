// How much the focus (1 to 5) of sessions and the interest in the course (1 to 5)
// affect the grade, at equal study minutes, in the PERSON'S OWN DATA. Pure
// functions (no DB).
//
// Predictors (indices): 0 constant, 1 time, 2 focus, 3 interest.
// Linear regression: grade = a + b1 * log(1 + hours) + b2 * focus [+ b3 * interest].
// Honesty above all: with little data, no variation, or an
// effect that chance explains, the result says so instead of making up a
// number.
import { RATING_MAX, RATING_MIN } from '../common/rating.constants';
import {
  MAX_SAMPLE_MINUTES,
  MIN_SAMPLE_MINUTES,
} from './grade-projection.util';

// Graded tasks with rated sessions: with fewer, three parameters
// (base, time, focus) fit anything.
export const MIN_FOCUS_SAMPLES = 8;

// Interest has one more parameter and, above all, only varies between courses:
// requires more tasks and distinct courses with different interest, otherwise the
// "effect" is just the difficulty of each course in disguise.
export const MIN_INTEREST_SAMPLES = 12;
export const MIN_INTEREST_AREAS = 4;

// Minimum standard deviation (in points from 1 to 5). If the same value is almost
// always given, there is no way to measure its effect.
export const MIN_RATING_STD = 0.4;

// Minimum share of the task time that must be rated for the
// average focus of the task to be worth anything.
export const MIN_RATED_SHARE = 0.5;

const MINUTES_PER_HOUR = 60;
// Determinant below this: the factors move together (collinearity).
const SINGULAR_PIVOT = 1e-9;
const FOCUS_INDEX = 2;
const INTEREST_INDEX = 3;

// Two-sided critical t at 80% (same interval as the other models), df 1..30.
const T_CRITICAL_80 = [
  3.078, 1.886, 1.638, 1.533, 1.476, 1.44, 1.415, 1.397, 1.383, 1.372, 1.363,
  1.356, 1.35, 1.345, 1.341, 1.337, 1.333, 1.33, 1.328, 1.325, 1.323, 1.321,
  1.319, 1.318, 1.316, 1.315, 1.314, 1.313, 1.311, 1.31,
];
const T_CRITICAL_80_LARGE_DF = 1.282;

export interface FocusSample {
  minutes: number;
  // Average focus of the task (1..5), weighted by the minutes of each session.
  focus: number;
  // Grade normalized to 0..1 on the program scale.
  fraction: number;
  // The user interest in the course (1..5), if rated.
  interest?: number;
  // Course of the task: interest only varies between courses.
  areaId?: string;
}

export type EffectOutcome =
  | { kind: 'not_enough_data'; sampleSize: number }
  | { kind: 'no_variation'; sampleSize: number }
  | { kind: 'inconclusive'; sampleSize: number; effect: number }
  | {
      kind: 'clear';
      sampleSize: number;
      // Fraction of the scale per additional point (may be negative).
      effect: number;
      low: number;
      high: number;
    };

function tCritical(degreesOfFreedom: number): number {
  if (degreesOfFreedom < 1) return Infinity;
  return T_CRITICAL_80[degreesOfFreedom - 1] ?? T_CRITICAL_80_LARGE_DF;
}

const isRating = (value: number) => value >= RATING_MIN && value <= RATING_MAX;

export function cleanFocusSamples(samples: FocusSample[]): FocusSample[] {
  return samples.filter(
    (s) =>
      Number.isFinite(s.minutes) &&
      Number.isFinite(s.focus) &&
      Number.isFinite(s.fraction) &&
      s.minutes >= MIN_SAMPLE_MINUTES &&
      s.minutes <= MAX_SAMPLE_MINUTES &&
      isRating(s.focus) &&
      s.fraction >= 0 &&
      s.fraction <= 1 &&
      (s.interest === undefined ||
        (Number.isFinite(s.interest) && isRating(s.interest))),
  );
}

// Gauss-Jordan inverse with partial pivoting; null if the matrix is singular.
function invert(matrix: number[][]): number[][] | null {
  const size = matrix.length;
  const work = matrix.map((row, r) => [
    ...row,
    ...Array.from({ length: size }, (_, c) => (r === c ? 1 : 0)),
  ]);
  for (let col = 0; col < size; col++) {
    let pivotRow = col;
    for (let r = col + 1; r < size; r++) {
      if (Math.abs(work[r][col]) > Math.abs(work[pivotRow][col])) pivotRow = r;
    }
    if (Math.abs(work[pivotRow][col]) < SINGULAR_PIVOT) return null;
    [work[col], work[pivotRow]] = [work[pivotRow], work[col]];
    const pivot = work[col][col];
    work[col] = work[col].map((value) => value / pivot);
    for (let r = 0; r < size; r++) {
      if (r === col) continue;
      const factor = work[r][col];
      work[r] = work[r].map((value, c) => value - factor * work[col][c]);
    }
  }
  return work.map((row) => row.slice(size));
}

function standardDeviation(values: number[]): number {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance =
    values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

// Least squares; returns the effect (coefficient) and the 80% margin of the
// predictor `index`, or null if the factors are collinear.
function fitOls(
  rows: number[][],
  ys: number[],
  index: number,
): { effect: number; margin: number } | null {
  const size = rows[0].length;
  const xtx = Array.from({ length: size }, () =>
    new Array<number>(size).fill(0),
  );
  const xty = new Array<number>(size).fill(0);
  rows.forEach((row, k) => {
    for (let r = 0; r < size; r++) {
      xty[r] += row[r] * ys[k];
      for (let c = 0; c < size; c++) xtx[r][c] += row[r] * row[c];
    }
  });

  const inverse = invert(xtx);
  if (!inverse) return null;
  const beta = inverse.map((row) =>
    row.reduce((sum, v, c) => sum + v * xty[c], 0),
  );

  let sumSquaredResiduals = 0;
  rows.forEach((row, k) => {
    const predicted = row.reduce((sum, v, c) => sum + v * beta[c], 0);
    sumSquaredResiduals += (ys[k] - predicted) ** 2;
  });
  const degreesOfFreedom = rows.length - size;
  const variance = sumSquaredResiduals / degreesOfFreedom;
  const standardError = Math.sqrt(
    Math.max(0, variance * inverse[index][index]),
  );
  return {
    effect: beta[index],
    margin: tCritical(degreesOfFreedom) * standardError,
  };
}

function toOutcome(
  fit: { effect: number; margin: number } | null,
  sampleSize: number,
): EffectOutcome {
  if (!fit) return { kind: 'no_variation', sampleSize };
  if (Math.abs(fit.effect) <= fit.margin) {
    return { kind: 'inconclusive', sampleSize, effect: fit.effect };
  }
  return {
    kind: 'clear',
    sampleSize,
    effect: fit.effect,
    low: fit.effect - fit.margin,
    high: fit.effect + fit.margin,
  };
}

const timeFeature = (minutes: number) =>
  Math.log(1 + minutes / MINUTES_PER_HOUR);

/** Effect of focus on the grade, at equal study time. */
export function fitFocusEffect(rawSamples: FocusSample[]): EffectOutcome {
  const samples = cleanFocusSamples(rawSamples);
  const n = samples.length;
  if (n < MIN_FOCUS_SAMPLES) return { kind: 'not_enough_data', sampleSize: n };
  if (standardDeviation(samples.map((s) => s.focus)) < MIN_RATING_STD) {
    return { kind: 'no_variation', sampleSize: n };
  }
  const rows = samples.map((s) => [1, timeFeature(s.minutes), s.focus]);
  return toOutcome(
    fitOls(
      rows,
      samples.map((s) => s.fraction),
      FOCUS_INDEX,
    ),
    n,
  );
}

/**
 * Effect of interest in the course on the grade, at equal time and focus. Only uses
 * tasks from courses where you rated interest, and requires several
 * courses with different interest (see MIN_INTEREST_AREAS).
 */
export function fitInterestEffect(rawSamples: FocusSample[]): EffectOutcome {
  const samples = cleanFocusSamples(rawSamples).filter(
    (s) => s.interest !== undefined,
  );
  const n = samples.length;
  const areaCount = new Set(samples.map((s) => s.areaId)).size;
  if (n < MIN_INTEREST_SAMPLES || areaCount < MIN_INTEREST_AREAS) {
    return { kind: 'not_enough_data', sampleSize: n };
  }
  const interests = samples.map((s) => s.interest as number);
  if (standardDeviation(interests) < MIN_RATING_STD) {
    return { kind: 'no_variation', sampleSize: n };
  }
  const rows = samples.map((s) => [
    1,
    timeFeature(s.minutes),
    s.focus,
    s.interest as number,
  ]);
  return toOutcome(
    fitOls(
      rows,
      samples.map((s) => s.fraction),
      INTEREST_INDEX,
    ),
    n,
  );
}
