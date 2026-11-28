// Pure statistics for the duration predictor: no Prisma, no state.

/** Quantile by linear interpolation (q in [0,1]). Returns NaN for an empty list. */
export function quantile(values: number[], q: number): number {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const position = (sorted.length - 1) * Math.min(1, Math.max(0, q));
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  const weight = position - lower;
  return sorted[lower] * (1 - weight) + sorted[upper] * weight;
}

// Minimum sample to judge outliers: with fewer, the IQR is not reliable and
// good data would be thrown away.
const MIN_SAMPLES_FOR_OUTLIER_CHECK = 12;
// Tukey "far out" fence (Q3 + 3*IQR): only catches values far outside the
// normal, like a focus session left running from one day to the next,
// and not tasks that simply took longer.
const OUTLIER_IQR_MULTIPLIER = 3;

/**
 * Removes absurdly high durations from training. Returns the indices to
 * keep, so the caller can filter its own rows in parallel.
 * The lower limit does not apply: a short task is never a "data error".
 */
export function keepIndicesWithoutUpperOutliers(actuals: number[]): number[] {
  const all = actuals.map((_, index) => index);
  if (actuals.length < MIN_SAMPLES_FOR_OUTLIER_CHECK) return all;

  const q1 = quantile(actuals, 0.25);
  const q3 = quantile(actuals, 0.75);
  const fence = q3 + OUTLIER_IQR_MULTIPLIER * (q3 - q1);
  return all.filter((index) => actuals[index] <= fence);
}

export interface RatioInterval {
  // Multipliers over the point prediction: interval = [p*low, p*high].
  lowRatio: number;
  highRatio: number;
}

// With no information at all, the interval collapses to the prediction itself.
export const NEUTRAL_INTERVAL: RatioInterval = { lowRatio: 1, highRatio: 1 };

const INTERVAL_LOW_QUANTILE = 0.1;
const INTERVAL_HIGH_QUANTILE = 0.9;
const MIN_RATIO = 0.3;
const MAX_RATIO = 4;

/**
 * Interval of ~80% from how much the actual deviated from the predicted in
 * training, as a ratio (actual/predicted) because durations are positive and
 * skewed upwards: a 30 min error weighs differently on a 40 min
 * task and on a 4 h one.
 *
 * Residuals are computed on the training set itself, so they underestimate the
 * future error. That is why the interval widens by 1 + 1/sqrt(n): little with many
 * samples, quite a lot with few.
 */
export function computeRatioInterval(
  actuals: number[],
  predictions: number[],
): RatioInterval {
  const ratios: number[] = [];
  for (let i = 0; i < actuals.length; i++) {
    if (predictions[i] > 0) ratios.push(actuals[i] / predictions[i]);
  }
  if (ratios.length < 2) return NEUTRAL_INTERVAL;

  const widen = 1 + 1 / Math.sqrt(ratios.length);
  const low = Math.min(1, quantile(ratios, INTERVAL_LOW_QUANTILE)) / widen;
  const high = Math.max(1, quantile(ratios, INTERVAL_HIGH_QUANTILE)) * widen;

  return {
    lowRatio: Math.max(MIN_RATIO, low),
    highRatio: Math.min(MAX_RATIO, high),
  };
}
