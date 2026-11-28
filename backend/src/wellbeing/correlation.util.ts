import { MIN_CORRELATION_SAMPLES } from './wellbeing.constants';

// |r| thresholds for the label shown to the user (Cohen convention).
const STRENGTH_THRESHOLDS: { min: number; label: CorrelationStrength }[] = [
  { min: 0.5, label: 'strong' },
  { min: 0.3, label: 'moderate' },
  { min: 0.1, label: 'weak' },
  { min: 0, label: 'none' },
];
// Deviation below this = practically all values equal (r undefined).
const MIN_STD = 1e-9;

export type CorrelationStrength = 'none' | 'weak' | 'moderate' | 'strong';

export type CorrelationResult =
  | { kind: 'not_enough_data'; sampleSize: number }
  | { kind: 'no_variation'; sampleSize: number }
  | {
      kind: 'ok';
      sampleSize: number;
      // Pearson coefficient, -1 to 1, rounded to 2 decimals.
      r: number;
      strength: CorrelationStrength;
    };

function mean(values: number[]): number {
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

/**
 * Raw Pearson coefficient (unrounded, no minimum sample), or null
 * if one side does not vary. Shared with the Spearman of N48 (area-ratings).
 */
export function pearsonCoefficient(pairs: [number, number][]): number | null {
  if (pairs.length === 0) return null;
  const xs = pairs.map(([x]) => x);
  const ys = pairs.map(([, y]) => y);
  const mx = mean(xs);
  const my = mean(ys);
  let cov = 0;
  let vx = 0;
  let vy = 0;
  for (const [x, y] of pairs) {
    cov += (x - mx) * (y - my);
    vx += (x - mx) ** 2;
    vy += (y - my) ** 2;
  }
  if (Math.sqrt(vx) < MIN_STD || Math.sqrt(vy) < MIN_STD) return null;
  return cov / Math.sqrt(vx * vy);
}

// Pearson correlation between (x, y) pairs. Says "not enough data" or
// "no variation" instead of making up a number.
export function pearson(pairs: [number, number][]): CorrelationResult {
  const sampleSize = pairs.length;
  if (sampleSize < MIN_CORRELATION_SAMPLES) {
    return { kind: 'not_enough_data', sampleSize };
  }
  const coefficient = pearsonCoefficient(pairs);
  if (coefficient === null) {
    return { kind: 'no_variation', sampleSize };
  }
  const r = Math.round(coefficient * 100) / 100;
  const strength =
    STRENGTH_THRESHOLDS.find((t) => Math.abs(r) >= t.min)?.label ?? 'none';
  return { kind: 'ok', sampleSize, r, strength };
}
