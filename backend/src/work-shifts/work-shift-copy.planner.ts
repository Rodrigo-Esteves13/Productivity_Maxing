import {
  addUtcDays,
  diffUtcDays,
  parseDateKey,
  toDateKey,
} from '../common/date-key.util';
import { isDayOff } from './days-off.util';
import type { CommuteMode } from '@prisma/client';
import type { CopyWeekMode } from './work-shifts.constants';

// Fields of a shift that matter for copying (no ids or owners).
export interface ShiftSource {
  commitmentId: string | null;
  label: string | null;
  bufferMinutes: number;
  date: Date;
  startMinutes: number;
  endMinutes: number;
  // Own address and transport of a one-off event (no location): used
  // by the itinerary for the trips. They were lost when copying the week.
  address: string | null;
  commuteMode: CommuteMode | null;
}

// A shift to be created: either weekly (dayOfWeek) or one-off (dateKey).
export interface ShiftDraft {
  commitmentId: string | null;
  label: string | null;
  bufferMinutes: number;
  dayOfWeek: number | null;
  dateKey: string | null;
  startMinutes: number;
  endMinutes: number;
  // Own address and transport of a one-off event (no location): used
  // by the itinerary for the trips. They were lost when copying the week.
  address: string | null;
  commuteMode: CommuteMode | null;
}

interface CopyContext {
  fromWeekStart: Date;
  toWeekStart: Date;
}

// Table instead of if/switch: each mode says how a source shift turns into
// a draft. Adding a mode is adding a line.
const DRAFT_BUILDERS: Record<
  CopyWeekMode,
  (source: ShiftSource, context: CopyContext) => ShiftDraft
> = {
  'one-off': (source, { fromWeekStart, toWeekStart }) => {
    const offset = diffUtcDays(fromWeekStart, source.date);
    return {
      ...baseFields(source),
      dayOfWeek: null,
      dateKey: toDateKey(addUtcDays(toWeekStart, offset)),
    };
  },
  fixed: (source) => ({
    ...baseFields(source),
    dayOfWeek: source.date.getUTCDay(),
    dateKey: null,
  }),
};

function baseFields(source: ShiftSource) {
  return {
    commitmentId: source.commitmentId,
    label: source.label,
    bufferMinutes: source.bufferMinutes,
    startMinutes: source.startMinutes,
    endMinutes: source.endMinutes,
    address: source.address,
    commuteMode: source.commuteMode,
  };
}

// Two shifts are "the same" if they have the same location (or name), the same
// day and the same hours. Used to never duplicate when copying twice.
export function shiftIdentity(draft: ShiftDraft): string {
  const place = draft.commitmentId ?? draft.label ?? '';
  const day = draft.dayOfWeek ?? draft.dateKey ?? '';
  return `${place}|${day}|${draft.startMinutes}|${draft.endMinutes}`;
}

export interface CopyPlan {
  toCreate: ShiftDraft[];
  skipped: number;
  // Skipped because they fall on a fixed day off of the location.
  dayOffSkipped: number;
}

// Weekday (0=Sunday..6=Saturday) on which a draft falls.
function weekdayOf(draft: ShiftDraft): number | null {
  if (draft.dayOfWeek !== null) return draft.dayOfWeek;
  return draft.dateKey ? parseDateKey(draft.dateKey).getUTCDay() : null;
}

/**
 * Computes what to create when copying a week. Pure (no DB): `existing` are
 * the shifts already in the destination, to skip duplicates.
 * `daysOffByCommitment` (location id -> fixed days off) skips the shifts
 * that would fall on a day off of their location.
 */
export function planWeekCopy(
  mode: CopyWeekMode,
  sources: ShiftSource[],
  existing: ShiftDraft[],
  context: CopyContext,
  daysOffByCommitment: ReadonlyMap<string, readonly number[]> = new Map(),
): CopyPlan {
  const seen = new Set(existing.map(shiftIdentity));
  const toCreate: ShiftDraft[] = [];
  let skipped = 0;
  let dayOffSkipped = 0;

  for (const source of sources) {
    const draft = DRAFT_BUILDERS[mode](source, context);
    if (
      draft.commitmentId &&
      isDayOff(daysOffByCommitment.get(draft.commitmentId), weekdayOf(draft))
    ) {
      dayOffSkipped += 1;
      continue;
    }
    const identity = shiftIdentity(draft);
    if (seen.has(identity)) {
      skipped += 1;
      continue;
    }
    seen.add(identity);
    toCreate.push(draft);
  }

  return { toCreate, skipped, dayOffSkipped };
}
