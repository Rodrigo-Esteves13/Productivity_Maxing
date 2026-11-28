import { MINUTES_PER_HOUR, MS_PER_MINUTE } from '../common/time.constants';
import { toLisbonWeekdayHour } from '../common/date-key.util';

// Default window and limits of the `days` query param.
export const DISTRACTION_STATS_DEFAULT_DAYS = 90;
export const DISTRACTION_STATS_MIN_DAYS = 7;
export const DISTRACTION_STATS_MAX_DAYS = 365;

// Fewer sessions than this in a bucket = small sample (early signal, not a
// conclusion). The bucket is still returned, only flagged.
export const DISTRACTION_STATS_MIN_SESSIONS = 3;

export const HOURS_PER_DAY = 24;
const PER_HOUR_DECIMALS = 100;

// Fixed order of effort levels (Effort enum in the schema). A task without
// effort counts as MODERATE (schema rule); a session without a task has no
// effort and is left out of this dimension.
export const EFFORT_ORDER = [
  'LIGHT',
  'MODERATE',
  'HEAVY',
  'EXHAUSTIVE',
] as const;
export const DEFAULT_EFFORT = 'MODERATE';

export interface DistractionSessionInput {
  startedAt: Date;
  endedAt: Date | null;
  distractionCount: number;
  area: { id: string; name: string; colorHex: string | null } | null;
  // null = session without a task; a task without effort arrives already resolved by the caller
  // as `null` on the task and is treated here as DEFAULT_EFFORT.
  task: { effort: string | null } | null;
}

export interface DistractionBucket {
  sessions: number;
  totalMinutes: number;
  distractions: number;
  // Explicit denominator of distractionsPerHour: focus hours = raw
  // minutes / 60 (rounded to 2 places). distractionsPerHour = distractions
  // / focusHours, with the raw minutes (not the rounded ones).
  focusHours: number;
  distractionsPerHour: number;
  lowSample: boolean;
}

export interface HourBucket extends DistractionBucket {
  hour: number;
}

export interface AreaBucket extends DistractionBucket {
  areaId: string | null;
  areaName: string | null;
  areaColorHex: string | null;
}

export interface EffortBucket extends DistractionBucket {
  effort: string;
}

export interface DistractionStats {
  windowDays: number;
  minSessions: number;
  // Finished sessions, with duration > 0, that went into the numbers.
  totalSessions: number;
  byHour: HourBucket[];
  byArea: AreaBucket[];
  byEffort: EffortBucket[];
}

interface Accumulator {
  sessions: number;
  rawMinutes: number;
  distractions: number;
}

function newAcc(): Accumulator {
  return { sessions: 0, rawMinutes: 0, distractions: 0 };
}

function add(acc: Accumulator, minutes: number, distractions: number): void {
  acc.sessions += 1;
  acc.rawMinutes += minutes;
  acc.distractions += distractions;
}

function round2(value: number): number {
  return Math.round(value * PER_HOUR_DECIMALS) / PER_HOUR_DECIMALS;
}

function finish(acc: Accumulator, minSessions: number): DistractionBucket {
  const focusHours = acc.rawMinutes / MINUTES_PER_HOUR;
  return {
    sessions: acc.sessions,
    totalMinutes: Math.round(acc.rawMinutes),
    distractions: acc.distractions,
    focusHours: round2(focusHours),
    distractionsPerHour: round2(acc.distractions / focusHours),
    lowSample: acc.sessions < minSessions,
  };
}

/**
 * Aggregates finished sessions into distractions per hour of day (Lisbon time of the
 * session START), per Area and per task effort level. The day
 * window is applied by the caller in the query; here it only aggregates. Buckets without
 * minutes do not exist (a session with duration <= 0 is ignored), so there is never
 * a division by zero.
 */
export function aggregateDistractionStats(
  sessions: DistractionSessionInput[],
  windowDays: number = DISTRACTION_STATS_DEFAULT_DAYS,
  minSessions: number = DISTRACTION_STATS_MIN_SESSIONS,
): DistractionStats {
  const hours = new Map<number, Accumulator>();
  const areas = new Map<
    string,
    { acc: Accumulator; area: DistractionSessionInput['area'] }
  >();
  const efforts = new Map<string, Accumulator>();
  let totalSessions = 0;

  for (const session of sessions) {
    if (!session.endedAt) continue;
    const minutes =
      (session.endedAt.getTime() - session.startedAt.getTime()) / MS_PER_MINUTE;
    if (!(minutes > 0)) continue;
    const distractions = Math.max(0, session.distractionCount);
    totalSessions += 1;

    const { hour } = toLisbonWeekdayHour(session.startedAt);
    const hourAcc = hours.get(hour) ?? newAcc();
    add(hourAcc, minutes, distractions);
    hours.set(hour, hourAcc);

    const areaKey = session.area?.id ?? 'none';
    const areaEntry = areas.get(areaKey) ?? {
      acc: newAcc(),
      area: session.area,
    };
    add(areaEntry.acc, minutes, distractions);
    areas.set(areaKey, areaEntry);

    if (session.task) {
      const effort = session.task.effort ?? DEFAULT_EFFORT;
      const effortAcc = efforts.get(effort) ?? newAcc();
      add(effortAcc, minutes, distractions);
      efforts.set(effort, effortAcc);
    }
  }

  const byHour: HourBucket[] = [];
  for (let hour = 0; hour < HOURS_PER_DAY; hour++) {
    const acc = hours.get(hour);
    if (acc) byHour.push({ hour, ...finish(acc, minSessions) });
  }

  const byArea: AreaBucket[] = Array.from(areas.entries())
    .map(([key, { acc, area }]) => ({
      areaId: key === 'none' ? null : key,
      areaName: area?.name ?? null,
      areaColorHex: area?.colorHex ?? null,
      ...finish(acc, minSessions),
    }))
    .sort((a, b) => b.totalMinutes - a.totalMinutes);

  const byEffort: EffortBucket[] = [];
  for (const effort of EFFORT_ORDER) {
    const acc = efforts.get(effort);
    if (acc) byEffort.push({ effort, ...finish(acc, minSessions) });
  }

  return {
    windowDays,
    minSessions,
    totalSessions,
    byHour,
    byArea,
    byEffort,
  };
}
