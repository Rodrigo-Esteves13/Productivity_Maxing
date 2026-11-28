import { MINUTES_PER_HOUR } from './timeConstants';
import type { RatingCorrelation, RatingCourseRow, RatingQuadrants, RatingStats } from '../types/models';

// |r| below this = no clear relationship; the other thresholds separate weak,
// moderate and strong (only used as text in the UI).
const NO_RELATION_BELOW = 0.2;
const MODERATE_FROM = 0.4;
const STRONG_FROM = 0.6;

// With few courses a high |r| is often chance: below this no
// strength word is used (only "early signal" with r and n) and a warning is shown.
export const STRONG_WORDING_MIN_N = 8;
// Fewer rated courses than this in a grid: no highlighted cell.
export const QUADRANT_MIN_RATED = 3;

export type CorrelationId = keyof RatingStats['correlations'];
export type CorrelationStrength = 'none' | 'weak' | 'moderate' | 'strong';
export type CorrelationDirection = 'positive' | 'negative' | 'none';

export const CORRELATION_IDS: CorrelationId[] = [
  'teacherVsGrade',
  'courseVsGrade',
  'focusVsGrade',
  'courseVsFocus',
];

export type ReadyCorrelation = {
  kind: 'ready';
  direction: CorrelationDirection;
  strength: CorrelationStrength;
  /** Small sample: the UI shows no strength word. */
  small: boolean;
  r: number;
  n: number;
};
export type CorrelationReading =
  | { kind: 'insufficient'; n: number }
  | { kind: 'noVariation'; n: number }
  | ReadyCorrelation;

export function correlationStrength(r: number): CorrelationStrength {
  const abs = Math.abs(r);
  if (abs < NO_RELATION_BELOW) return 'none';
  if (abs < MODERATE_FROM) return 'weak';
  if (abs < STRONG_FROM) return 'moderate';
  return 'strong';
}

export function isSmallSample(n: number): boolean {
  return n < STRONG_WORDING_MIN_N;
}

export function readCorrelation(c: RatingCorrelation): CorrelationReading {
  if (c.enough && (c.reason === 'no_variation' || c.r === null)) return { kind: 'noVariation', n: c.n };
  if (!c.enough || c.r === null) return { kind: 'insufficient', n: c.n };
  const strength = correlationStrength(c.r);
  const direction: CorrelationDirection =
    strength === 'none' ? 'none' : c.r > 0 ? 'positive' : 'negative';
  return { kind: 'ready', direction, strength, small: isSmallSample(c.n), r: c.r, n: c.n };
}

/** i18n key of the plain sentence for a correlation. */
export function correlationSentenceKey(id: CorrelationId, direction: CorrelationDirection): string {
  return `ratings.corr.${id}.${direction}`;
}

/** i18n key of the card summary: early signal if the sample is small, otherwise the strongest link. */
export function cardInsightKey(id: CorrelationId, direction: CorrelationDirection, n: number): string {
  return `ratings.card.${isSmallSample(n) ? 'early' : 'strongest'}.${id}.${direction}`;
}

/** The ready correlation with the strongest clear relationship, or null. */
export function strongestCorrelation(
  correlations: RatingStats['correlations'],
): { id: CorrelationId; reading: ReadyCorrelation } | null {
  let best: { id: CorrelationId; reading: ReadyCorrelation } | null = null;
  for (const id of CORRELATION_IDS) {
    const reading = readCorrelation(correlations[id]);
    if (reading.kind !== 'ready' || reading.direction === 'none') continue;
    if (!best || Math.abs(reading.r) > Math.abs(best.reading.r)) best = { id, reading };
  }
  return best;
}

/** i18n key of the metadata line. Small sample: no strength word. */
export function correlationMetaKey(reading: Pick<ReadyCorrelation, 'strength' | 'small'>): string {
  if (reading.small && reading.strength !== 'none') return 'ratings.corr.meta.small';
  return `ratings.corr.meta.${reading.strength}`;
}

export function quadrantTotal(q: RatingQuadrants): number {
  return q.likedGradeHigh + q.likedGradeLow + q.notLikedGradeHigh + q.notLikedGradeLow;
}

export function ratedCourseCount(courses: RatingCourseRow[]): number {
  return courses.filter((c) => c.teacherRating !== null || c.courseLiking !== null).length;
}

export function formatNumber(value: number, lang: string, fractionDigits = 1): string {
  return new Intl.NumberFormat(lang, { maximumFractionDigits: fractionDigits }).format(value);
}

export function formatPercent(fraction: number, lang: string): string {
  return new Intl.NumberFormat(lang, { style: 'percent', maximumFractionDigits: 0 }).format(fraction);
}

export function formatHours(minutes: number, lang: string): string {
  return formatNumber(minutes / MINUTES_PER_HOUR, lang, 1);
}
