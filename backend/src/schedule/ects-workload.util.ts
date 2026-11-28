import { MS_PER_MINUTE } from '../common/time.constants';
import {
  isRealDateKey,
  lisbonDayBounds,
  parseDateKey,
} from '../common/date-key.util';
import { MS_PER_DAY } from '../common/time.constants';

// Maximum number of days (inclusive) an ECTS workload request may cover: caps
// the DB work per request.
export const ECTS_MAX_RANGE_DAYS = 400;

// Re-exported to avoid breaking old imports (lives in common/date-key.util).
export { isRealDateKey };

// Number of days in the range, inclusive at both ends.
export function ectsRangeDays(fromKey: string, toKey: string): number {
  return (
    Math.round(
      (parseDateKey(toKey).getTime() - parseDateKey(fromKey).getTime()) /
        MS_PER_DAY,
    ) + 1
  );
}

export interface EctsClassSlice {
  subject: string;
  startMinutes: number;
  endMinutes: number;
  cancelled: boolean;
  // null = not marked yet; counts as a class held.
  attended: boolean | null;
}

export interface EctsStudySlice {
  areaId: string | null;
  startedAt: Date;
  endedAt: Date | null;
}

export interface EctsAreaInput {
  id: string;
  name: string;
  credits: number | null;
}

export interface EctsCourseRow {
  areaId: string;
  name: string;
  credits: number;
  classMinutes: number;
  studyMinutes: number;
}

export interface EctsWorkloadResult {
  courses: EctsCourseRow[];
  unlinkedSubjects: string[];
}

// [start, end) window in UTC instants covering the Lisbon calendar days from
// fromKey to toKey (inclusive). It is not UTC midnight: in summer
// Lisbon midnight is 23:00 UTC of the previous day.
export function ectsStudyWindow(
  fromKey: string,
  toKey: string,
): { start: Date; end: Date } {
  return {
    start: lisbonDayBounds(fromKey).start,
    end: lisbonDayBounds(toKey).end,
  };
}

// Today only classes that have already ended count (end <= now, in Lisbon
// minutes); previous days count in full.
export function keepFinishedClasses<T extends { endMinutes: number }>(
  rows: Array<T & { dateKey: string }>,
  todayKey: string,
  nowMinutes: number,
): T[] {
  return rows.filter(
    (row) => row.dateKey !== todayKey || row.endMinutes <= nowMinutes,
  );
}

// Combines classes held (not cancelled, attendance != false) and finished study
// per course with credits. Courses without credits (>0) are left out.
export function buildEctsWorkload(
  classes: EctsClassSlice[],
  sessions: EctsStudySlice[],
  subjectToArea: Map<string, string>,
  areas: EctsAreaInput[],
  window: { start: Date; end: Date },
): EctsWorkloadResult {
  const classByArea = new Map<string, number>();
  const unlinked = new Set<string>();
  for (const c of classes) {
    if (c.cancelled || c.attended === false) continue;
    const areaId = subjectToArea.get(c.subject);
    if (!areaId) {
      unlinked.add(c.subject);
      continue;
    }
    const minutes = Math.max(0, c.endMinutes - c.startMinutes);
    classByArea.set(areaId, (classByArea.get(areaId) ?? 0) + minutes);
  }

  const studyByArea = new Map<string, number>();
  for (const s of sessions) {
    if (!s.areaId || !s.endedAt) continue;
    const startMs = s.startedAt.getTime();
    if (startMs < window.start.getTime() || startMs >= window.end.getTime()) {
      continue;
    }
    const minutes = Math.max(
      0,
      (s.endedAt.getTime() - startMs) / MS_PER_MINUTE,
    );
    studyByArea.set(s.areaId, (studyByArea.get(s.areaId) ?? 0) + minutes);
  }

  const courses: EctsCourseRow[] = [];
  for (const area of areas) {
    if (area.credits === null || area.credits <= 0) continue;
    courses.push({
      areaId: area.id,
      name: area.name,
      credits: area.credits,
      classMinutes: Math.round(classByArea.get(area.id) ?? 0),
      studyMinutes: Math.round(studyByArea.get(area.id) ?? 0),
    });
  }

  return { courses, unlinkedSubjects: [...unlinked].sort() };
}
