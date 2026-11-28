// Day keys "YYYY-MM-DD" and day arithmetic, always in UTC. The app
// stores the "day" of a class/shift/task as midnight UTC of that day
// (Lisbon time), so mixing local getters here reintroduces the
// wrong day bug already documented in useSchedule.ts (frontend).

import { lisbonWallClockToUtc } from '../calendar/feed/ics-feed.builder';
import {
  APP_TIME_ZONE,
  ISO_DATE_KEY_LENGTH,
  MINUTES_PER_HOUR,
  MS_PER_DAY,
} from './time.constants';

export const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function toDateKey(date: Date): string {
  return date.toISOString().slice(0, ISO_DATE_KEY_LENGTH);
}

export function parseDateKey(key: string): Date {
  return new Date(`${key}T00:00:00.000Z`);
}

// "YYYY-MM-DD" that really is a calendar day (rejects 2026-13-01 and
// 2026-02-31, which the regex alone lets through).
export function isRealDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_KEY_PATTERN.test(value)) return false;
  const parsed = parseDateKey(value);
  return !Number.isNaN(parsed.getTime()) && toDateKey(parsed) === value;
}

export function addUtcDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

export function diffUtcDays(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / MS_PER_DAY);
}

/**
 * "Now" in Lisbon time via Intl (the process runs in UTC on Render,
 * getHours() would give the wrong hour half the year). `today` is midnight
 * UTC of that calendar day, the same format stored in classes/shifts.
 */
export function getLisbonNow(): { today: Date; nowMinutes: number } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: APP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date());

  const get = (type: string) =>
    parts.find((p) => p.type === type)?.value ?? '0';
  const today = new Date(
    Date.UTC(Number(get('year')), Number(get('month')) - 1, Number(get('day'))),
  );
  return {
    today,
    nowMinutes: Number(get('hour')) * MINUTES_PER_HOUR + Number(get('minute')),
  };
}

// "YYYY-MM-DD" key of the calendar day in Lisbon of a specific instant
// (a session at 00:30 Lisbon in summer is still 23:30 UTC the day before).
export function toLisbonDateKey(at: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
}

// Day of week (0=Sunday..6=Saturday) and hour (0-23) of an instant in Lisbon
// time. getDay()/getHours() read the process timezone (UTC on Render).
const LISBON_WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};
const lisbonWeekdayHourFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: APP_TIME_ZONE,
  weekday: 'short',
  hour: '2-digit',
  hourCycle: 'h23',
});

export function toLisbonWeekdayHour(at: Date): {
  dayOfWeek: number;
  hour: number;
} {
  const parts = lisbonWeekdayHourFormat.formatToParts(at);
  const weekday = parts.find((p) => p.type === 'weekday')?.value ?? 'Sun';
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  return { dayOfWeek: LISBON_WEEKDAY_INDEX[weekday] ?? 0, hour };
}

// Start and end (exclusive) of a Lisbon day as UTC instants, to
// filter "today" without depending on the server timezone (UTC on Render).
export function lisbonDayBounds(dateKey: string): { start: Date; end: Date } {
  const nextKey = toDateKey(addUtcDays(parseDateKey(dateKey), 1));
  return {
    start: lisbonWallClockToUtc(dateKey, 0),
    end: lisbonWallClockToUtc(nextKey, 0),
  };
}
