// Relationship between study minutes and grade obtained, fitted to your
// history. Pure functions (no DB) so they can be tested separately.
//
// Honesty above all: with few tasks or no clear relationship between
// study and grade, the result is "no prediction" instead of a nice number.

// Minimum number of tasks (completed, graded and with logged time) to
// fit a model. With fewer, a line passes through anything.
export const MIN_SAMPLES_COURSE = 5;
export const MIN_SAMPLES_OVERALL = 6;

// Below this r² study explains less than ~15% of the grade variation:
// the slope may be pure chance, so nothing is projected.
export const MIN_R_SQUARED = 0.15;

// Sessions above this on a single task are almost certainly a forgotten
// running session, and would ruin the fit.
export const MAX_SAMPLE_MINUTES = 1500;
// Below this the logged time is noise (opened and closed the session).
export const MIN_SAMPLE_MINUTES = 10;

// z of ~80% (same interval PredictionService uses for minutes).
const Z_80 = 1.2816;

export interface GradeSample {
  minutes: number;
  // Grade normalized to 0..1 on the program scale ((grade - min) / (max - min)).
  fraction: number;
}

export interface GradeModel {
  intercept: number;
  slope: number;
  rSquared: number;
  residualStd: number;
  sampleSize: number;
}

export type ModelOutcome =
  | { kind: 'ok'; model: GradeModel }
  | { kind: 'not_enough_data'; sampleSize: number }
  | { kind: 'no_clear_link'; sampleSize: number; rSquared: number };

// Diminishing returns: the 1st hour is worth more than the 10th.
function toFeature(minutes: number): number {
  return Math.log(1 + minutes / 60);
}

export function cleanSamples(samples: GradeSample[]): GradeSample[] {
  return samples.filter(
    (s) =>
      Number.isFinite(s.minutes) &&
      Number.isFinite(s.fraction) &&
      s.minutes >= MIN_SAMPLE_MINUTES &&
      s.minutes <= MAX_SAMPLE_MINUTES &&
      s.fraction >= 0 &&
      s.fraction <= 1,
  );
}

export function fitGradeModel(
  rawSamples: GradeSample[],
  minSamples: number,
): ModelOutcome {
  const samples = cleanSamples(rawSamples);
  const n = samples.length;
  if (n < minSamples) return { kind: 'not_enough_data', sampleSize: n };

  const xs = samples.map((s) => toFeature(s.minutes));
  const ys = samples.map((s) => s.fraction);
  const meanX = xs.reduce((a, b) => a + b, 0) / n;
  const meanY = ys.reduce((a, b) => a + b, 0) / n;

  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }

  // You studied (almost) always the same time, or always got the same
  // grade: there is no variation to derive a relationship from.
  if (sxx < 1e-9 || syy < 1e-9) {
    return { kind: 'no_clear_link', sampleSize: n, rSquared: 0 };
  }

  const slope = sxy / sxx;
  const intercept = meanY - slope * meanX;
  const rSquared = (sxy * sxy) / (sxx * syy);

  if (slope <= 0 || rSquared < MIN_R_SQUARED) {
    return { kind: 'no_clear_link', sampleSize: n, rSquared };
  }

  let sumSquaredResiduals = 0;
  for (let i = 0; i < n; i++) {
    const residual = ys[i] - (intercept + slope * xs[i]);
    sumSquaredResiduals += residual * residual;
  }
  const residualStd = Math.sqrt(sumSquaredResiduals / Math.max(1, n - 2));

  return {
    kind: 'ok',
    model: { intercept, slope, rSquared, residualStd, sampleSize: n },
  };
}

const clampFraction = (value: number) => Math.min(1, Math.max(0, value));

export interface FractionProjection {
  expected: number;
  low: number;
  high: number;
}

export function projectFraction(
  model: GradeModel,
  minutes: number,
): FractionProjection {
  const expected = model.intercept + model.slope * toFeature(minutes);
  const margin = Z_80 * model.residualStd;
  return {
    expected: clampFraction(expected),
    low: clampFraction(expected - margin),
    high: clampFraction(expected + margin),
  };
}

/** How much the expected grade rises (as a fraction of the scale) per `extraMinutes` more. */
export function marginalFractionGain(
  model: GradeModel,
  minutes: number,
  extraMinutes: number,
): number {
  const before = projectFraction(model, minutes).expected;
  const after = projectFraction(model, minutes + extraMinutes).expected;
  return Math.max(0, after - before);
}

/**
 * Study minutes for the expected grade to reach `targetFraction`, or
 * null if not even with the maximum study the data covers (MAX_SAMPLE_MINUTES)
 * the model gets there. In that case nothing is promised.
 */
export function minutesForFraction(
  model: GradeModel,
  targetFraction: number,
): number | null {
  const ceiling = model.intercept + model.slope * toFeature(MAX_SAMPLE_MINUTES);
  if (targetFraction > ceiling) return null;
  const feature = (targetFraction - model.intercept) / model.slope;
  const minutes = (Math.exp(feature) - 1) * 60;
  return Math.max(0, Math.round(minutes));
}

export function fractionToGrade(
  fraction: number,
  scale: { min: number; max: number },
): number {
  return scale.min + fraction * (scale.max - scale.min);
}

export function gradeToFraction(
  grade: number,
  scale: { min: number; max: number },
): number {
  return (grade - scale.min) / (scale.max - scale.min);
}

export interface ChosenModel {
  outcome: ModelOutcome;
  basis: 'course' | 'overall';
}

/**
 * Picks the course model when there is enough data and the relationship is
 * clear; otherwise falls back to the global one (all courses together). A course with
 * a weak relationship does NOT fall back to the global one just to give a number: it
 * only falls back if it has little data (lack of data is the program's, not a conclusion).
 */
export function chooseModel(
  courseSamples: GradeSample[],
  overallOutcome: ModelOutcome,
): ChosenModel {
  const courseOutcome = fitGradeModel(courseSamples, MIN_SAMPLES_COURSE);
  if (courseOutcome.kind === 'ok') {
    return { outcome: courseOutcome, basis: 'course' };
  }
  if (courseOutcome.kind === 'no_clear_link') {
    return { outcome: courseOutcome, basis: 'course' };
  }
  return { outcome: overallOutcome, basis: 'overall' };
}
