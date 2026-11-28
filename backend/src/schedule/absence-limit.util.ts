import type { SubjectAttendance } from './attendance-summary.util';

// Mirror of frontend/src/lib/attendanceLimit.ts (same values and same
// semantics of "near"/"over"). Keep the two in sync.
export const DEFAULT_ABSENCE_LIMIT_PCT = 25;
export const NEAR_LIMIT_RATIO = 0.8;
// Minimum sample: with few classes held, 1 absence is already 100%. Below this
// number of classes held (present + absences + unmarked) there is no "near"/"over".
// Only exists here (push notification); the frontend (attendanceLimit.ts) does not apply it yet.
export const MIN_HELD_CLASSES = 4;
const FULL_PERCENT = 100;

export type AbsenceRisk = 'none' | 'near' | 'over';

// Absences over the classes already held (present + absences + unmarked).
export function absenceShare(row: SubjectAttendance): number | null {
  const held = row.attended + row.missed + row.unmarked;
  return held > 0 ? (row.missed / held) * FULL_PERCENT : null;
}

export function absenceRisk(
  row: SubjectAttendance,
  limitPct = DEFAULT_ABSENCE_LIMIT_PCT,
): AbsenceRisk {
  const held = row.attended + row.missed + row.unmarked;
  if (held < MIN_HELD_CLASSES) return 'none';
  const share = absenceShare(row);
  if (share === null || row.missed === 0) return 'none';
  if (share >= limitPct) return 'over';
  return share >= limitPct * NEAR_LIMIT_RATIO ? 'near' : 'none';
}
