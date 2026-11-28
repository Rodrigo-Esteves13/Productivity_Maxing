import type { ImportScheduleRow } from '../types/models';
import { translateNow } from '../i18n/translate';

// App time zone: many portals publish in UTC ("Z" suffix) or with
// TZID; the rest of the feature (ClassOccurrence.startMinutes,
// User.quietHoursStart, StudyPlanService) always works in Lisbon local
// time. This conversion is the only place where that happens. After
// this, "minutes since midnight" no longer needs to know that time
// zones exist.
const SCHEDULE_TIMEZONE = 'Europe/Lisbon';

/**
 * Import options, for any institution (nothing here is specific to
 * one university). All optional: without options, the behaviour is the
 * usual "automatic" one.
 */
export interface IcsImportOptions {
  // How to get the subject name from SUMMARY:
  // 'auto' = split by `subjectSeparator`; with 3+ parts uses the 3rd (format
  //          "course | year | subject | class group"), otherwise the whole title;
  // 'whole' = whole title; number (1-based) = that part.
  subjectSegment: 'auto' | 'whole' | number;
  subjectSeparator: string;
  // Words that introduce the teacher in DESCRIPTION ("Docente:",
  // "Professor:", "Teacher:"...). Case-insensitive, without the ":".
  professorKeywords: string[];
  // Only imports events whose SUMMARY contains AT LEAST one (empty = all).
  includeKeywords: string[];
  // Ignora eventos cujo SUMMARY contenha alguma (ex: "Feriado", "Exame").
  excludeKeywords: string[];
}

export const DEFAULT_PROFESSOR_KEYWORDS = [
  'docente',
  'professor',
  'professora',
  'teacher',
  'lecturer',
  'instructor',
  'profesor',
];

export const DEFAULT_ICS_IMPORT_OPTIONS: IcsImportOptions = {
  subjectSegment: 'auto',
  subjectSeparator: '|',
  professorKeywords: DEFAULT_PROFESSOR_KEYWORDS,
  includeKeywords: [],
  excludeKeywords: [],
};

export interface ParseIcsScheduleResult {
  rows: ImportScheduleRow[];
  errors: string[];
}

/**
 * Parses a class timetable .ics from any institution (format
 * adjustable with IcsImportOptions). DELIBERATELY does not interpret RRULE/EXDATE: the
 * real file uses neither, it is a flat list of one VEVENT
 * per class per week (see the comment on ClassOccurrence in
 * schema.prisma). If one day the institution starts publishing recurring
 * events, this silently ignores RRULE/EXDATE and treats each
 * VEVENT by its own date, which remains the safest
 * behaviour (never invents occurrences that are not explicit in the
 * file).
 */
export function parseIcsSchedule(
  icsText: string,
  options: Partial<IcsImportOptions> = {},
): ParseIcsScheduleResult {
  const opts: IcsImportOptions = { ...DEFAULT_ICS_IMPORT_OPTIONS, ...options };
  const lines = unfoldLines(icsText);
  const events = splitIntoVEvents(lines);

  const rows: ImportScheduleRow[] = [];
  const errors: string[] = [];

  events.forEach((eventLines, index) => {
    try {
      const row = parseVEvent(eventLines, opts);
      if (row) rows.push(row);
    } catch (error) {
      const message = error instanceof Error ? error.message : translateNow('import.unknownError');
      errors.push(translateNow('import.icsEventError', { n: index + 1, message }));
    }
  });

  return { rows, errors };
}

// Joins "folded" lines (continuation of a long property on a
// following line that starts with space/tab) into a single array of logical
// lines (RFC 5545 rule). The Maiêutica export does not use this in
// practice (long lines, e.g. SUMMARY, come whole), but it is cheap to
// support correctly and avoids a fragile parser the day that changes.
function unfoldLines(icsText: string): string[] {
  const rawLines = icsText.split(/\r\n|\n|\r/);
  const logical: string[] = [];

  for (const line of rawLines) {
    if ((line.startsWith(' ') || line.startsWith('\t')) && logical.length > 0) {
      logical[logical.length - 1] += line.slice(1);
    } else if (line.length > 0) {
      logical.push(line);
    }
  }

  return logical;
}

function splitIntoVEvents(lines: string[]): string[][] {
  const events: string[][] = [];
  let current: string[] | null = null;

  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') {
      current = [];
    } else if (line === 'END:VEVENT') {
      if (current) events.push(current);
      current = null;
    } else if (current) {
      current.push(line);
    }
  }

  return events;
}

const ICS_STATUS_CANCELLED = 'CANCELLED';

function parseVEvent(
  lines: string[],
  opts: IcsImportOptions,
): ImportScheduleRow | null {
  const props = new Map<string, string>();
  // Parameters (e.g. TZID) per property.
  const params = new Map<string, string>();

  for (const line of lines) {
    const colonIndex = line.indexOf(':');
    if (colonIndex === -1) continue;
    // "SUMMARY;LANGUAGE=pt-pt" -> the property name is only "SUMMARY", the
    // rest before the ':' are parameters we do not need to interpret
    // here (we do not look at TZID, for example: see the note in the file
    // header about this always assuming UTC/Z).
    const [rawName, ...rawParams] = line.slice(0, colonIndex).split(';');
    const name = rawName.toUpperCase();
    const value = line.slice(colonIndex + 1);
    const tzid = rawParams.find((p) => p.toUpperCase().startsWith('TZID='));
    if (tzid) params.set(name, tzid.slice(5).replace(/^"|"$/g, ''));
    // If the same property appears twice (it should not, but to be
    // safe), the last one is kept: not worth breaking the whole
    // import because of that.
    props.set(name, value);
  }

  const uid = props.get('UID');
  const dtstartRaw = props.get('DTSTART');
  const dtendRaw = props.get('DTEND');
  const summaryRaw = props.get('SUMMARY');

  if (!uid) throw new Error('Missing UID.');
  if (!dtstartRaw) throw new Error('Missing DTSTART.');
  if (!dtendRaw) throw new Error('Missing DTEND.');
  if (!summaryRaw) throw new Error('Missing SUMMARY.');

  // Class cancelled in the portal: it is not a class (does not block the plan, does not count
  // as attendance to mark, does not go to Google).
  if (props.get('STATUS')?.trim().toUpperCase() === ICS_STATUS_CANCELLED) return null;
  if (!passesKeywordFilters(summaryRaw, opts)) return null;

  const start = toLisbonWallClock(dtstartRaw, params.get('DTSTART'));
  const end = toLisbonWallClock(dtendRaw, params.get('DTEND') ?? params.get('DTSTART'));

  if (end.dateKey !== start.dateKey) {
    // A class crossing local midnight is not something expected
    // from a university timetable: more likely a time zone error
    // in the source file. Instead of rejecting the whole line,
    // it only happens on the start day and runs to the end of that day.
    // Better a slightly wrong block than losing the class.
    end.minutes = 24 * 60;
  }

  if (start.minutes >= end.minutes) {
    throw new Error('DTSTART is not before DTEND.');
  }

  const location = props.get('LOCATION')?.trim() || undefined;
  const description = props.get('DESCRIPTION');

  return {
    date: `${start.dateKey}T00:00:00.000Z`,
    startMinutes: start.minutes,
    endMinutes: end.minutes,
    subject: extractSubject(summaryRaw, opts),
    location,
    professor: description ? extractProfessor(description, opts) : undefined,
    externalUid: uid.trim(),
  };
}

function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

// Include/exclude by keyword (without accents, without uppercase).
function passesKeywordFilters(summary: string, opts: IcsImportOptions): boolean {
  const text = normalize(unescapeIcsText(summary));
  const has = (kw: string) => kw.trim() !== '' && text.includes(normalize(kw.trim()));
  if (opts.excludeKeywords.some(has)) return false;
  if (opts.includeKeywords.some((k) => k.trim() !== '')) {
    return opts.includeKeywords.some(has);
  }
  return true;
}

// "1-INF | 3º Ano | Computação Móvel | ClassGroup A" -> "Computação Móvel" (auto).
// If the format is different, the part (or the whole title) is chosen in the
// import options; it never breaks, it always falls back to the whole SUMMARY.
function extractSubject(summary: string, opts: IcsImportOptions): string {
  const whole = unescapeIcsText(summary).trim();
  if (opts.subjectSegment === 'whole' || !opts.subjectSeparator) return whole;

  const parts = whole
    .split(opts.subjectSeparator)
    .map((p) => p.trim())
    .filter(Boolean);

  if (opts.subjectSegment === 'auto') {
    return parts.length >= 3 ? parts[2] : whole;
  }
  return parts[opts.subjectSegment - 1] ?? whole;
}

// DESCRIPTION comes with escaped "\n" and a line "<keyword>: Name" (Docente,
// Professor, Teacher...). The keywords are configurable.
function extractProfessor(description: string, opts: IcsImportOptions): string | undefined {
  const keywords = opts.professorKeywords.map((k) => normalize(k.trim()).replace(/:$/, '')).filter(Boolean);
  if (keywords.length === 0) return undefined;
  for (const rawLine of unescapeIcsText(description).split('\n')) {
    const line = rawLine.trim();
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    if (keywords.includes(normalize(line.slice(0, colon).trim()))) {
      return line.slice(colon + 1).trim() || undefined;
    }
  }
  return undefined;
}

// ICS text escaping (RFC 5545 §3.3.11): \\ -> \, \; -> ;, \, -> ,,
// \n or \N -> real line break. Order matters: \\ must be
// handled first, otherwise "\\n" would be read as "\" + newline instead of
// staying a literal "\" followed by "n".
//
// The placeholder  (start of the Unicode Private Use Area, never
// used in normal text) protects a literal "\" from being caught by the
// following steps. It used to be \u0000, but that is a control
// character and oxlint (no-control-regex) flagged it;  serves the
// same purpose without triggering the warning.
function unescapeIcsText(value: string): string {
  return value
    .replace(/\\\\/g, '\uE000') // temporary placeholder for literal "\\"
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\uE000/g, '\\');
}

// Converts "20260914T171500Z" (UTC), "20260914T171500" with TZID, or without
// time zone ("floating" local time) to the day and minutes in app time
// (Europe/Lisbon). An unknown TZID falls back to local time without converting
// instead of breaking the import.
function toLisbonWallClock(
  value: string,
  tzid?: string,
): {
  dateKey: string;
  minutes: number;
} {
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/.exec(value);
  if (!match) {
    throw new Error(`Unrecognized date/time format: "${value}".`);
  }

  const [, year, month, day, hour, minute, second, zulu] = match;
  const asUtcMs = Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second),
  );

  let instantMs: number | null = null;
  if (zulu) {
    instantMs = asUtcMs;
  } else if (tzid && isValidTimeZone(tzid)) {
    instantMs = wallClockToInstant(asUtcMs, tzid);
  }

  // Floating time (no Z, no valid TZID): already local time, do not convert.
  if (instantMs === null) {
    return {
      dateKey: `${year}-${month}-${day}`,
      minutes: Number(hour) * 60 + Number(minute),
    };
  }

  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: SCHEDULE_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(instantMs));

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '0';
  return {
    dateKey: `${get('year')}-${get('month')}-${get('day')}`,
    minutes: Number(get('hour')) * 60 + Number(get('minute')),
  };
}

function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

// UTC instant whose wall-clock time in `tz` is the requested one (two passes
// are enough to correct the offset, incl. clock changes).
function wallClockToInstant(wallAsUtcMs: number, tz: string): number {
  const offsetAt = (ms: number) => {
    const p = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(ms));
    const g = (t: string) => Number(p.find((x) => x.type === t)?.value ?? 0);
    return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - ms;
  };
  let guess = wallAsUtcMs - offsetAt(wallAsUtcMs);
  guess = wallAsUtcMs - offsetAt(guess);
  return guess;
}
