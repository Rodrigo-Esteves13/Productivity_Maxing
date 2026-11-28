import { createHash } from 'crypto';
import { MINUTES_PER_DAY } from '../study-plan/study-plan.constants';
import { MINUTES_PER_HOUR } from '../common/time.constants';
import { addUtcDays, parseDateKey, toDateKey } from '../common/date-key.util';
import {
  CALENDAR_TIME_ZONE,
  COLOR_ID_BY_KIND,
  PMAXING_EVENT_MARKER,
} from './schedule-sync.constants';
import type {
  DesiredEvent,
  ExistingSyncedEvent,
  SyncDiff,
} from './schedule-sync.types';
import type { ItineraryLeg } from '../schedule/itinerary.builder';

// Pure sync logic: no Prisma, no network, no clock.
// ScheduleSyncService loads the data and runs the diff against Google.

export interface SyncClassInput {
  id: string;
  date: string;
  startMinutes: number;
  endMinutes: number;
  subject: string;
  location: string | null;
  professor: string | null;
}

export interface SyncShiftInput {
  shiftId: string;
  // No location and not recurring = one-off event (doctor, interview...).
  commitmentId: string | null;
  isRecurring: boolean;
  date: string;
  startMinutes: number;
  endMinutes: number;
  bufferMinutes: number;
  label: string | null;
}

export interface SyncStudyInput {
  date: string;
  startMinutes: number;
  endMinutes: number;
  taskId: string;
  taskTitle: string;
  isOvertime: boolean;
}

// A trip from the day itinerary (ItineraryService), already decided: home ->
// place, place -> home or direct between two places.
export interface SyncTravelInput {
  date: string;
  leg: ItineraryLeg;
}

// Day on which a place with worksOnHolidays=false does not work due to a holiday.
export interface SyncHolidayInput {
  commitmentId: string | null;
  date: string;
  label: string | null;
}

export interface BuildInput {
  holidays?: SyncHolidayInput[];
  classes: SyncClassInput[];
  shifts: SyncShiftInput[];
  study: SyncStudyInput[];
  travel: SyncTravelInput[];
}

const LATE_TRAVEL_DESCRIPTION =
  'This trip does not fit before the next start: you may arrive late.';

function hashOf(parts: (string | number | null)[]): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

// Types sent to Google as all-day events (start/end with `date`).
const ALL_DAY_KINDS: ReadonlySet<DesiredEvent['kind']> = new Set(['holiday']);
const ALL_DAY_HASH_MARKER = 'all_day';

export function isAllDayEvent(event: Pick<DesiredEvent, 'kind'>): boolean {
  return ALL_DAY_KINDS.has(event.kind);
}

function makeEvent(
  fields: Omit<DesiredEvent, 'contentHash'>,
): DesiredEvent | null {
  const start = Math.max(0, fields.startMinutes);
  const end = Math.min(MINUTES_PER_DAY, fields.endMinutes);
  if (end <= start) return null;

  const parts: (string | number | null)[] = [
    fields.kind,
    // The color goes into the hash: changing the color of a type updates the
    // events already created in Google Calendar on the next sync.
    COLOR_ID_BY_KIND[fields.kind],
    fields.title,
    fields.date,
    start,
    end,
    fields.description,
    fields.location,
  ];
  // Only on all-day ones: old holidays (00:00-24:00 block) change hash
  // once and become all-day; the other types stay the same.
  if (isAllDayEvent(fields)) parts.push(ALL_DAY_HASH_MARKER);

  return {
    ...fields,
    startMinutes: start,
    endMinutes: end,
    contentHash: hashOf(parts),
  };
}

function pushIfValid(target: DesiredEvent[], event: DesiredEvent | null): void {
  if (event) target.push(event);
}

function travelTitle(leg: ItineraryLeg): string {
  return leg.kind === 'to_home' ? 'Travel home' : `Travel to ${leg.toLabel}`;
}

export function buildDesiredEvents(input: BuildInput): DesiredEvent[] {
  const events: DesiredEvent[] = [];

  for (const c of input.classes) {
    pushIfValid(
      events,
      makeEvent({
        sourceKey: `class:${c.id}`,
        kind: 'class',
        date: c.date,
        startMinutes: c.startMinutes,
        endMinutes: c.endMinutes,
        title: c.subject,
        description: c.professor ? `Professor: ${c.professor}` : null,
        location: c.location,
      }),
    );
  }

  for (const s of input.shifts) {
    const isOneTimeEvent = s.commitmentId === null && !s.isRecurring;
    pushIfValid(
      events,
      makeEvent({
        sourceKey: `shift:${s.shiftId}:${s.date}`,
        kind: isOneTimeEvent ? 'event' : 'work',
        date: s.date,
        startMinutes: s.startMinutes,
        endMinutes: s.endMinutes,
        title: s.label ?? (isOneTimeEvent ? 'Event' : 'Work'),
        description: null,
        location: null,
      }),
    );
  }

  // Holiday without work: all-day event so that Google Calendar shows
  // that there is no shift that day. Minutes 0-1440 are only for the
  // stored row and the diff; Google receives `date` (see toGoogleEventBody).
  for (const h of input.holidays ?? []) {
    pushIfValid(
      events,
      makeEvent({
        sourceKey: `holiday:${h.commitmentId ?? 'none'}:${h.date}`,
        kind: 'holiday',
        date: h.date,
        startMinutes: 0,
        endMinutes: MINUTES_PER_DAY,
        title: h.label ? `No work: ${h.label}` : 'No work (holiday)',
        description: 'Holiday: no shift scheduled.',
        location: null,
      }),
    );
  }

  // Trips: decided by the itinerary (goes home between two things only if
  // there is time; otherwise goes direct).
  for (const { date, leg } of input.travel) {
    pushIfValid(
      events,
      makeEvent({
        sourceKey: `travel:${date}:${leg.key}`,
        kind: 'travel',
        date,
        startMinutes: leg.start,
        endMinutes: leg.end,
        title: travelTitle(leg),
        description: leg.late ? LATE_TRAVEL_DESCRIPTION : null,
        location: null,
      }),
    );
  }

  for (const b of input.study) {
    pushIfValid(
      events,
      makeEvent({
        sourceKey: `study:${b.date}:${b.taskId}:${b.startMinutes}`,
        kind: b.isOvertime ? 'study_overtime' : 'study',
        date: b.date,
        startMinutes: b.startMinutes,
        endMinutes: b.endMinutes,
        title: `Study: ${b.taskTitle}`,
        description: b.isOvertime
          ? 'Overtime block: this study time goes past your daily limit.'
          : 'Suggested by your study plan.',
        location: null,
      }),
    );
  }

  return events;
}

export interface DiffContext {
  todayKey: string;
  nowMinutes: number;
}

/**
 * Compares what should exist with what we have already sent. An event that is
 * no longer wanted is only deleted if it has not happened yet: the study plan
 * only generates future blocks, so THIS morning's block "disappears" from the
 * plan in the afternoon and deleting it from the calendar would rewrite the past.
 */
export function diffEvents(
  desired: DesiredEvent[],
  existing: ExistingSyncedEvent[],
  ctx: DiffContext,
): SyncDiff {
  const existingByKey = new Map(existing.map((e) => [e.sourceKey, e]));
  const desiredKeys = new Set(desired.map((d) => d.sourceKey));

  const toCreate: DesiredEvent[] = [];
  const toUpdate: SyncDiff['toUpdate'] = [];
  let unchangedCount = 0;

  for (const d of desired) {
    const match = existingByKey.get(d.sourceKey);
    if (!match) toCreate.push(d);
    else if (match.contentHash !== d.contentHash)
      toUpdate.push({ desired: d, existing: match });
    else unchangedCount += 1;
  }

  const toDelete = existing.filter((e) => {
    if (desiredKeys.has(e.sourceKey)) return false;
    const alreadyHappened =
      e.date < ctx.todayKey ||
      (e.date === ctx.todayKey && e.endMinutes <= ctx.nowMinutes);
    return !alreadyHappened;
  });

  return { toCreate, toUpdate, toDelete, unchangedCount };
}

// ---------------------------------------------------------- corpo Google

function toGoogleDateTime(date: string, minutes: number): string {
  // 24:00 does not exist in RFC3339: midnight is 00:00 of the next day.
  const dayOffset = Math.floor(minutes / MINUTES_PER_DAY);
  const dayKey = toDateKey(addUtcDays(parseDateKey(date), dayOffset));
  const inDay = minutes % MINUTES_PER_DAY;
  const hh = String(Math.floor(inDay / MINUTES_PER_HOUR)).padStart(2, '0');
  const mm = String(inDay % MINUTES_PER_HOUR).padStart(2, '0');
  return `${dayKey}T${hh}:${mm}:00`;
}

type GoogleEventTime =
  { date: string } | { dateTime: string; timeZone: string };

function eventTimes(event: DesiredEvent): {
  start: GoogleEventTime;
  end: GoogleEventTime;
} {
  if (isAllDayEvent(event)) {
    // All-day in Google: `end` is exclusive (the next day), without time
    // or timezone.
    return {
      start: { date: event.date },
      end: { date: toDateKey(addUtcDays(parseDateKey(event.date), 1)) },
    };
  }
  return {
    start: {
      dateTime: toGoogleDateTime(event.date, event.startMinutes),
      timeZone: CALENDAR_TIME_ZONE,
    },
    end: {
      dateTime: toGoogleDateTime(event.date, event.endMinutes),
      timeZone: CALENDAR_TIME_ZONE,
    },
  };
}

/** Event body for the Google Calendar API (create and update). */
export function toGoogleEventBody(event: DesiredEvent) {
  return {
    summary: event.title,
    description: event.description ?? undefined,
    location: event.location ?? undefined,
    ...eventTimes(event),
    colorId: COLOR_ID_BY_KIND[event.kind],
    // A day without work must not mark the person as busy.
    ...(event.kind === 'holiday' && { transparency: 'transparent' }),
    // No notifications: bulk classes and study blocks must not
    // ring the phone on every event.
    reminders: { useDefault: false },
    extendedProperties: { private: { pmaxing: PMAXING_EVENT_MARKER } },
  };
}
