import { FULL_PERCENT } from './percent';
import { MINUTES_PER_HOUR, MS_PER_DAY } from './timeConstants';
import type { EctsWorkloadCourse } from '../types/models';

// ECTS workload: real hours (classes + study) per course against the hours
// expected to date. Pure functions, no React or storage.

// Work hours per credit (common reference value: 25 to 30).
export const MIN_HOURS_PER_CREDIT = 25;
export const MAX_HOURS_PER_CREDIT = 30;
export const DEFAULT_HOURS_PER_CREDIT = 27;

// Racio real / esperado ate hoje.
export const BELOW_EXPECTED_RATIO = 0.75;
export const ABOVE_EXPECTED_RATIO = 1.25;

// With less than this fraction of the period elapsed the sample is too small.
export const MIN_ELAPSED_FRACTION = 0.1;

export type WorkloadStatus = 'below' | 'onTrack' | 'above' | 'early';

export interface WorkloadRow {
  areaId: string;
  name: string;
  credits: number;
  classHours: number;
  studyHours: number;
  realHours: number;
  expectedFullHours: number;
  // null when the period has no end (no time scale).
  expectedSoFarHours: number | null;
  // real / expected to date; null without a scale or with expected at zero.
  ratio: number | null;
  // null without a time scale (only real hours are shown).
  status: WorkloadStatus | null;
}

export interface WorkloadTotals {
  classHours: number;
  studyHours: number;
  realHours: number;
  expectedFullHours: number;
  expectedSoFarHours: number | null;
  ratio: number | null;
  status: WorkloadStatus | null;
}

export interface EctsWorkloadResult {
  rows: WorkloadRow[];
  totals: WorkloadTotals;
}

export function clampHoursPerCredit(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_HOURS_PER_CREDIT;
  return Math.min(MAX_HOURS_PER_CREDIT, Math.max(MIN_HOURS_PER_CREDIT, Math.round(value)));
}

/**
 * Stored hours per credit value -> valid number. Empty, whitespace only,
 * NaN or missing give the default (Number('') would be 0 and become the minimum).
 */
export function parseStoredHoursPerCredit(raw: string | null): number {
  if (raw === null || raw.trim() === '') return DEFAULT_HOURS_PER_CREDIT;
  return clampHoursPerCredit(Number(raw));
}

export type ElapsedResult =
  | { kind: 'ok'; fraction: number }
  | { kind: 'noEnd' }
  | { kind: 'notStarted' }
  | { kind: 'invalid' };

function dayStartMs(isoDate: string): number {
  return Date.parse(isoDate.slice(0, 10));
}

/**
 * Fraction (0..1) of the period already elapsed, with the reason when there is no
 * scale. ISO dates (only the day counts). The end day is inclusive: the effective
 * end is the start of the following day.
 */
export function elapsedFraction(startDate: string, endDate: string | null, nowMs: number): ElapsedResult {
  const startMs = dayStartMs(startDate);
  if (!Number.isFinite(startMs)) return { kind: 'invalid' };
  const endDayMs = endDate === null ? null : dayStartMs(endDate);
  if (endDayMs !== null && (!Number.isFinite(endDayMs) || endDayMs <= startMs)) return { kind: 'invalid' };
  if (nowMs < startMs) return { kind: 'notStarted' };
  if (endDayMs === null) return { kind: 'noEnd' };
  const endExclusiveMs = endDayMs + MS_PER_DAY;
  return { kind: 'ok', fraction: Math.min(1, Math.max(0, (nowMs - startMs) / (endExclusiveMs - startMs))) };
}

export interface BarSegments {
  classPct: number;
  studyPct: number;
  expectedPct: number | null;
}

/**
 * Widths (% of the whole bar) of the segments. The scale is the larger of real
 * and expected to date, so 50% of expected takes up 50% of the bar.
 */
export function barSegments(classHours: number, studyHours: number, expectedSoFarHours: number | null): BarSegments {
  const scale = Math.max(classHours + studyHours, expectedSoFarHours ?? 0);
  const pct = (hours: number) => (scale > 0 ? (hours / scale) * FULL_PERCENT : 0);
  return {
    classPct: pct(classHours),
    studyPct: pct(studyHours),
    expectedPct: expectedSoFarHours === null ? null : pct(expectedSoFarHours),
  };
}

export function workloadStatus(ratio: number, fraction: number): WorkloadStatus {
  if (fraction < MIN_ELAPSED_FRACTION) return 'early';
  if (ratio < BELOW_EXPECTED_RATIO) return 'below';
  return ratio > ABOVE_EXPECTED_RATIO ? 'above' : 'onTrack';
}

function minutesToHours(minutes: number): number {
  return Math.max(0, minutes) / MINUTES_PER_HOUR;
}

function buildMetrics(expectedFullHours: number, realHours: number, fraction: number | null) {
  if (fraction === null) {
    return { expectedSoFarHours: null, ratio: null, status: null as WorkloadStatus | null };
  }
  const expectedSoFarHours = expectedFullHours * fraction;
  const ratio = expectedSoFarHours > 0 ? realHours / expectedSoFarHours : null;
  // No expected value yet (fraction 0) counts as "early".
  const status: WorkloadStatus = ratio === null ? 'early' : workloadStatus(ratio, fraction);
  return { expectedSoFarHours, ratio, status };
}

/** Rows per course (only with credits) sorted by ascending ratio, and totals. */
export function computeEctsWorkload(
  courses: readonly EctsWorkloadCourse[],
  hoursPerCredit: number,
  fraction: number | null,
): EctsWorkloadResult {
  const rows: WorkloadRow[] = courses
    .filter((course) => course.credits > 0)
    .map((course) => {
      const classHours = minutesToHours(course.classMinutes);
      const studyHours = minutesToHours(course.studyMinutes);
      const realHours = classHours + studyHours;
      const expectedFullHours = course.credits * hoursPerCredit;
      return {
        areaId: course.areaId,
        name: course.name,
        credits: course.credits,
        classHours,
        studyHours,
        realHours,
        expectedFullHours,
        ...buildMetrics(expectedFullHours, realHours, fraction),
      };
    })
    .sort((a, b) => {
      if (a.ratio === null && b.ratio === null) return a.name.localeCompare(b.name);
      if (a.ratio === null) return 1;
      if (b.ratio === null) return -1;
      return a.ratio - b.ratio || a.name.localeCompare(b.name);
    });

  const classHours = rows.reduce((sum, row) => sum + row.classHours, 0);
  const studyHours = rows.reduce((sum, row) => sum + row.studyHours, 0);
  const realHours = classHours + studyHours;
  const expectedFullHours = rows.reduce((sum, row) => sum + row.expectedFullHours, 0);
  return {
    rows,
    totals: { classHours, studyHours, realHours, expectedFullHours, ...buildMetrics(expectedFullHours, realHours, fraction) },
  };
}
