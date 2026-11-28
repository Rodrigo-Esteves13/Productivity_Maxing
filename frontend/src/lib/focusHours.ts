import type { DistractionHourBucket } from '../api/studySessionsService';
import { toLisbonWeekdayHour } from './studyWindow';

// Minimum hours of the day with a reliable sample (lowSample false) to compare.
export const FOCUS_HOURS_MIN_BUCKETS = 3;
// The worst hour must have at least X times the distractions/hour of the best; below
// this the difference is noise and nothing is recommended.
export const FOCUS_HOURS_MIN_GAP_RATIO = 2;
export const FOCUS_HOURS_RATE_DECIMALS = 1;

export interface FocusHours {
  bestHour: number;
  bestRate: number;
  worstHour: number;
  worstRate: number;
  // The Lisbon hour of `now` is the best / the worst of the user.
  nowIsBest: boolean;
  nowIsWorst: boolean;
}

// Fewest distractions/hour first; tie: more focus minutes (larger sample).
function compareCalm(a: DistractionHourBucket, b: DistractionHourBucket): number {
  return a.distractionsPerHour - b.distractionsPerHour || b.totalMinutes - a.totalMinutes;
}

/**
 * Best and worst focus hour (Lisbon time) from the per hour buckets.
 * Returns null with no recommendation: few reliable buckets or no clear difference.
 */
export function computeFocusHours(buckets: DistractionHourBucket[], now: Date): FocusHours | null {
  const reliable = buckets.filter((b) => !b.lowSample);
  if (reliable.length < FOCUS_HOURS_MIN_BUCKETS) return null;

  const sorted = [...reliable].sort(compareCalm);
  const best = sorted[0];
  // Worst = most distractions/hour; tie: more focus minutes.
  const worst = [...reliable].sort((a, b) => b.distractionsPerHour - a.distractionsPerHour || b.totalMinutes - a.totalMinutes)[0];
  if (worst.distractionsPerHour <= best.distractionsPerHour) return null;
  if (worst.distractionsPerHour < best.distractionsPerHour * FOCUS_HOURS_MIN_GAP_RATIO) return null;

  const { hour } = toLisbonWeekdayHour(now);
  return {
    bestHour: best.hour,
    bestRate: best.distractionsPerHour,
    worstHour: worst.hour,
    worstRate: worst.distractionsPerHour,
    nowIsBest: hour === best.hour,
    nowIsWorst: hour === worst.hour,
  };
}

// "20:00" or "8:00 PM" depending on the language. The hour is already Lisbon time,
// we only format it (fixed UTC so the browser zone does not shift it).
export function formatFocusHour(hour: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }).format(
    new Date(Date.UTC(2024, 0, 1, hour)),
  );
}
