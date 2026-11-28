// PURE logic of the .ics feed (no Prisma, no network, no clock): receives
// already computed events and returns the iCalendar text (RFC 5545).
// CalendarFeedService loads the data; this only formats it.

import {
  ISO_DATE_KEY_LENGTH,
  MS_PER_MINUTE,
  MS_PER_SECOND,
  APP_TIME_ZONE,
} from '../../common/time.constants';

export interface FeedEvent {
  // Stable across requests (never changes for the same event): it is what lets
  // the calendar client update an event instead of duplicating it.
  uid: string;
  title: string;
  description?: string | null;
  location?: string | null;
  // Category shown in some clients (class, work, study, task...).
  category?: string | null;
  // Timed event: already resolved UTC instants.
  start?: Date;
  end?: Date;
  // All-day event: "YYYY-MM-DD" (exclusive end = next day).
  allDayDate?: string;
}

const CRLF = '\r\n';
const PRODUCT_ID = '-//Productivity Maxing//Calendar Feed//EN';

/** Escapes property text (RFC 5545 3.3.11). */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/**
 * Folds a line at 75 octets (RFC 5545 3.1). Counts UTF-8 BYTES, not
 * characters: a title with accents went past 75 octets without noticing
 * and some clients reject the whole feed.
 */
export function foldIcsLine(line: string): string {
  const MAX_OCTETS = 75;
  const chunks: string[] = [];
  let current = '';
  let currentBytes = 0;
  // Continuations start with 1 space, which also counts toward the limit.
  let limit = MAX_OCTETS;

  for (const char of line) {
    const bytes = Buffer.byteLength(char, 'utf8');
    if (currentBytes + bytes > limit) {
      chunks.push(current);
      current = '';
      currentBytes = 0;
      limit = MAX_OCTETS - 1;
    }
    current += char;
    currentBytes += bytes;
  }
  chunks.push(current);
  return chunks.join(`${CRLF} `);
}

function pad(n: number, size = 2): string {
  return String(n).padStart(size, '0');
}

export function formatIcsUtc(date: Date): string {
  return (
    `${pad(date.getUTCFullYear(), 4)}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

function formatIcsDate(dateKey: string): string {
  return dateKey.replace(/-/g, '');
}

function nextDayKey(dateKey: string): string {
  const d = new Date(`${dateKey}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, ISO_DATE_KEY_LENGTH);
}

// Lisbon - UTC difference (in minutes) at a specific instant. The process
// runs in UTC on Render, so local getHours() is never used.
function lisbonOffsetMinutes(at: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: APP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second'),
  );
  // `at` without milliseconds so the difference is a round number of minutes.
  const atSeconds = Math.floor(at.getTime() / MS_PER_SECOND) * MS_PER_SECOND;
  return Math.round((asUtc - atSeconds) / MS_PER_MINUTE);
}

/**
 * "Day + minutes since midnight, in Lisbon time" -> UTC instant.
 * It is the format in which the app stores classes/shifts/study blocks. Does a
 * second pass because the offset may change between the guess and the
 * result (clock change night).
 */
export function lisbonWallClockToUtc(
  dateKey: string,
  minutesSinceMidnight: number,
): Date {
  const [year, month, day] = dateKey.split('-').map(Number);
  const guess =
    Date.UTC(year, month - 1, day, 0, 0, 0) +
    minutesSinceMidnight * MS_PER_MINUTE;
  const firstOffset = lisbonOffsetMinutes(new Date(guess));
  let utc = guess - firstOffset * MS_PER_MINUTE;
  const secondOffset = lisbonOffsetMinutes(new Date(utc));
  if (secondOffset !== firstOffset) utc = guess - secondOffset * MS_PER_MINUTE;
  return new Date(utc);
}

function eventLines(event: FeedEvent, stamp: string): string[] {
  const lines: string[] = [
    'BEGIN:VEVENT',
    `UID:${event.uid}`,
    `DTSTAMP:${stamp}`,
  ];

  if (event.allDayDate) {
    lines.push(`DTSTART;VALUE=DATE:${formatIcsDate(event.allDayDate)}`);
    lines.push(
      `DTEND;VALUE=DATE:${formatIcsDate(nextDayKey(event.allDayDate))}`,
    );
    // "Free" all day: it must not mark the day as busy.
    lines.push('TRANSP:TRANSPARENT');
  } else if (event.start && event.end) {
    lines.push(`DTSTART:${formatIcsUtc(event.start)}`);
    lines.push(`DTEND:${formatIcsUtc(event.end)}`);
  } else {
    return [];
  }

  lines.push(`SUMMARY:${escapeIcsText(event.title)}`);
  if (event.description) {
    lines.push(`DESCRIPTION:${escapeIcsText(event.description)}`);
  }
  if (event.location) lines.push(`LOCATION:${escapeIcsText(event.location)}`);
  if (event.category) lines.push(`CATEGORIES:${escapeIcsText(event.category)}`);
  lines.push('END:VEVENT');
  return lines;
}

/** Full .ics text (folded lines, terminated with CRLF). */
export function buildIcsFeed(
  events: FeedEvent[],
  options: { calendarName: string; now?: Date },
): string {
  const stamp = formatIcsUtc(options.now ?? new Date());
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${PRODUCT_ID}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(options.calendarName)}`,
    `X-WR-TIMEZONE:${APP_TIME_ZONE}`,
    // Refresh hints (Apple/Outlook respect them; Google decides on its own).
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
  ];

  for (const event of events) lines.push(...eventLines(event, stamp));
  lines.push('END:VCALENDAR');

  return lines.map(foldIcsLine).join(CRLF) + CRLF;
}
