import type { ClassOccurrence } from '../types/models';
import { formatClock } from './timeFormat';

// "Test with class time" suggestion: on a test/exam (event academic type)
// whose date has a class of the same course, proposes the time and duration
// of that class. Never applies by itself and never overrides a chosen time.

// Same minimum as the duration input (create-task.dto.ts).
const MIN_DURATION_MINUTES = 5;
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

export interface ClassTimeSuggestion {
  occurrenceId: string;
  /** "HH:MM" for the task time field. */
  time: string;
  durationMinutes: number;
  /** "HH:MM-HH:MM" for display. */
  rangeLabel: string;
}

export interface ClassTimeSuggestionInput {
  /** The chosen academic type is an event (test/exam). */
  isEventType: boolean;
  /** "YYYY-MM-DD" chosen in the form. */
  date: string;
  /** Time already set in the form ("HH:MM"), '' = no time. */
  calendarTime: string;
  /** The time/duration fields are visible in the form (isCalendarTimeFieldVisible). */
  timeFieldVisible: boolean;
  areaName: string | undefined;
  classes: ClassOccurrence[];
}

// The day of a class is the date part of the ISO (stored at midnight UTC), same
// as the rest of the timetable: never converted to the local zone, which shifted
// the day west of Greenwich.
function occurrenceDayKey(occurrence: ClassOccurrence): string {
  return occurrence.date.slice(0, 10);
}

function normalizeSubject(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// One name contains the other word by word (contiguous sequence): "Redes III - TP"
// contains "Redes III", but "Redes III" does not contain "Redes I". The shared
// matchesAreaName compares substrings ("redes iii" includes "redes i") and, on a
// day with only a Redes III class, suggested that time for a Redes I test.
function containsWords(haystack: string[], needle: string[]): boolean {
  if (needle.length === 0 || needle.length > haystack.length) return false;
  for (let start = 0; start + needle.length <= haystack.length; start += 1) {
    if (needle.every((word, i) => haystack[start + i] === word)) return true;
  }
  return false;
}

function matchesByWords(subject: string, areaName: string): boolean {
  const a = normalizeSubject(subject).split(' ').filter(Boolean);
  const b = normalizeSubject(areaName).split(' ').filter(Boolean);
  return containsWords(a, b) || containsWords(b, a);
}

export function classTimeSuggestion(input: ClassTimeSuggestionInput): ClassTimeSuggestion | null {
  const { isEventType, date, calendarTime, timeFieldVisible, areaName, classes } = input;
  // Without visible fields the click would have no visible effect and would save a hidden time.
  if (!isEventType || !timeFieldVisible || calendarTime || !areaName || !DAY_KEY.test(date)) return null;

  const dayClasses = classes.filter(
    (c) =>
      !c.cancelled && occurrenceDayKey(c) === date && c.endMinutes - c.startMinutes >= MIN_DURATION_MINUTES,
  );
  // Exact name first: "Redes I" must not catch classes of "Redes III".
  const wanted = normalizeSubject(areaName);
  let matched = dayClasses.filter((c) => normalizeSubject(c.subject) === wanted);
  if (matched.length === 0) {
    const partial = dayClasses.filter((c) => matchesByWords(c.subject, areaName));
    // Partial only works if unambiguous: two different courses => no suggestion.
    if (new Set(partial.map((c) => normalizeSubject(c.subject))).size > 1) return null;
    matched = partial;
  }
  // With several classes in the day, the first (and the one that is usually the test).
  const candidates = [...matched].sort((a, b) => a.startMinutes - b.startMinutes);

  const first = candidates[0];
  if (!first) return null;

  const durationMinutes = first.endMinutes - first.startMinutes;
  const time = formatClock(first.startMinutes);
  return {
    occurrenceId: first.id,
    time,
    durationMinutes,
    rangeLabel: `${time}-${formatClock(first.endMinutes)}`,
  };
}
