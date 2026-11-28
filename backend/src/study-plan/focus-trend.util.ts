// Average focus and average grade per week, to see the relationship forming before
// there is enough data for the model to conclude. Pure functions.
import { addUtcDays, toDateKey } from '../common/date-key.util';
import { roundTo } from '../common/round.util';

// How many weeks (ending at the current one) the chart shows.
export const FOCUS_TREND_WEEKS = 12;

const DAYS_PER_WEEK = 7;
const SUNDAY = 0;
const DAYS_FROM_MONDAY_TO_SUNDAY = 6;
const FULL_PERCENT = 100;
// Decimal places of the average focus (1 to 5) and of the grade in % of the scale.
const TREND_DECIMALS = 1;

export interface TrendSession {
  startedAt: Date;
  minutes: number;
  // null = session without rated focus (not included in the average).
  focus: number | null;
}

export interface TrendTask {
  // Task deadline: the grade "belongs" to that week.
  date: Date;
  // Grade normalized 0..1 on the program scale.
  fraction: number;
}

export interface TrendWeek {
  // Monday of the week, "YYYY-MM-DD".
  weekStart: string;
  avgFocus: number | null;
  ratedMinutes: number;
  avgGradePercent: number | null;
  gradedTasks: number;
}

/** Monday (UTC) of the week of `date`; Sunday counts toward the previous week. */
export function startOfUtcWeek(date: Date): Date {
  const midnight = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
  const day = midnight.getUTCDay();
  const diff = day === SUNDAY ? DAYS_FROM_MONDAY_TO_SUNDAY : day - 1;
  return addUtcDays(midnight, -diff);
}

/** Monday of the first week of the chart (to bound the queries). */
export function trendWindowStart(
  today: Date,
  weeks: number = FOCUS_TREND_WEEKS,
): Date {
  return addUtcDays(startOfUtcWeek(today), -(weeks - 1) * DAYS_PER_WEEK);
}

export function buildFocusTrend(
  sessions: TrendSession[],
  tasks: TrendTask[],
  today: Date,
  weeks: number = FOCUS_TREND_WEEKS,
): TrendWeek[] {
  const first = trendWindowStart(today, weeks);
  const buckets = new Map<
    string,
    { focusMinutes: number; ratedMinutes: number; fractions: number[] }
  >();
  for (let i = 0; i < weeks; i++) {
    buckets.set(toDateKey(addUtcDays(first, i * DAYS_PER_WEEK)), {
      focusMinutes: 0,
      ratedMinutes: 0,
      fractions: [],
    });
  }

  for (const session of sessions) {
    if (session.focus === null || session.minutes <= 0) continue;
    const bucket = buckets.get(toDateKey(startOfUtcWeek(session.startedAt)));
    if (!bucket) continue;
    bucket.ratedMinutes += session.minutes;
    bucket.focusMinutes += session.minutes * session.focus;
  }
  for (const task of tasks) {
    buckets
      .get(toDateKey(startOfUtcWeek(task.date)))
      ?.fractions.push(task.fraction);
  }

  return [...buckets.entries()].map(([weekStart, bucket]) => ({
    weekStart,
    avgFocus:
      bucket.ratedMinutes > 0
        ? roundTo(bucket.focusMinutes / bucket.ratedMinutes, TREND_DECIMALS)
        : null,
    ratedMinutes: Math.round(bucket.ratedMinutes),
    avgGradePercent:
      bucket.fractions.length > 0
        ? roundTo(
            (bucket.fractions.reduce((a, b) => a + b, 0) /
              bucket.fractions.length) *
              FULL_PERCENT,
            TREND_DECIMALS,
          )
        : null,
    gradedTasks: bucket.fractions.length,
  }));
}
