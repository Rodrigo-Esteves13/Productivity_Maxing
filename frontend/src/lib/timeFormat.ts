// Time formatting shared by the study plan, timetable and
// dashboard. Before, each component had its own copy of formatMinutes().

import { MINUTES_PER_DAY, MINUTES_PER_HOUR } from './timeConstants';
import { detectLanguage } from '../i18n/storage';
import { isUtcMidnight } from './dateKey';

/** Minutes since midnight -> "HH:MM". */
export function formatClock(minutes: number): string {
  const h = Math.floor(minutes / MINUTES_PER_HOUR).toString().padStart(2, '0');
  const m = (minutes % MINUTES_PER_HOUR).toString().padStart(2, '0');
  return `${h}:${m}`;
}

/** Duration in minutes -> "2h 30m", "45m" or "3h". */
export function formatDuration(totalMinutes: number): string {
  const rounded = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(rounded / MINUTES_PER_HOUR);
  const minutes = rounded % MINUTES_PER_HOUR;
  if (hours === 0) return `${minutes}m`;
  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`;
}

/** "HH:MM" (input type=time) -> minutes since midnight. */
export function parseClock(value: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const minutes = Number(match[1]) * MINUTES_PER_HOUR + Number(match[2]);
  return minutes >= 0 && minutes <= MINUTES_PER_DAY ? minutes : null;
}

/** "YYYY-MM-DD" -> "Mon, 5 Oct" (always in UTC, without shifting the day), in the app language. */
export function formatDayLabel(dateKey: string): string {
  return new Date(`${dateKey}T00:00:00Z`).toLocaleDateString(detectLanguage(), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}

// Short day name in the app language (Intl), instead of fixed "Mon".."Sun".
// 7 Jan 2024 was a Sunday, so 7 + dayOfWeek (0=Sun) gives the right day.
export function weekdayLabel(dayOfWeek: number, locale: string = detectLanguage()): string {
  return new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(new Date(2024, 0, 7 + dayOfWeek));
}

/** Short month name in the app language ("Sep", "9月", "set."). */
export function monthLabel(date: Date, locale: string = detectLanguage()): string {
  return new Intl.DateTimeFormat(locale, { month: 'short' }).format(date);
}

/**
 * Date of a task in the app language. A task without a time (UTC midnight) is
 * shown in UTC: with the local time zone, west of Greenwich (e.g. Brazil) the
 * deadline showed up a day early. A task with a time uses the local time zone.
 */
export function formatTaskDate(value: string, locale: string = detectLanguage()): string {
  const date = new Date(value);
  return date.toLocaleDateString(locale, isUtcMidnight(date) ? { timeZone: 'UTC' } : undefined);
}

/** Short date and time, in the app language (e.g. class group announcements and notes). */
export function formatDateTime(value: string, locale: string = detectLanguage()): string {
  return new Date(value).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
}
