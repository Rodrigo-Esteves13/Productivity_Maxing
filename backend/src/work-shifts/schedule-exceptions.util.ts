// How a weekly shift ends up on a concrete day after the exceptions
// (ScheduleException) and holidays. Pure, used by expandRange and by the
// tests.

export interface ExceptionRule {
  id: string;
  kind: 'OFF' | 'RETIME';
  shiftId: string | null;
  commitmentId: string | null;
  /** YYYY-MM-DD, inclusive. */
  startsOn: string;
  endsOn: string;
  startMinutes: number | null;
  endMinutes: number | null;
}

export interface RecurringShift {
  id: string;
  commitmentId: string | null;
  startMinutes: number;
  endMinutes: number;
  /** From the location; standalone shifts (no location) always keep the schedule. */
  worksOnHolidays: boolean;
}

export type SkipReason = 'OFF' | 'HOLIDAY';

export interface DayResolution {
  skipped: SkipReason | null;
  /** Exception that decided this day (to undo it in the grid). */
  exceptionId: string | null;
  retimed: boolean;
  startMinutes: number;
  endMinutes: number;
}

/** An exception catches the shift: the shift itself, the whole location, or all. */
function targets(rule: ExceptionRule, shift: RecurringShift): boolean {
  if (rule.shiftId !== null) return rule.shiftId === shift.id;
  if (rule.commitmentId !== null)
    return rule.commitmentId === shift.commitmentId;
  return true;
}

/**
 * `rules` comes from newest to oldest: on overlap the last one the person
 * created wins. An explicit exception beats the holiday (saying
 * "that day I start at 10h" is choosing to work on the holiday).
 */
export function resolveRecurringDay(
  shift: RecurringShift,
  dayKey: string,
  rules: readonly ExceptionRule[],
  holidays: ReadonlySet<string>,
): DayResolution {
  const rule = rules.find(
    (r) => r.startsOn <= dayKey && r.endsOn >= dayKey && targets(r, shift),
  );
  if (rule?.kind === 'OFF') {
    return { ...normal(shift), skipped: 'OFF', exceptionId: rule.id };
  }
  if (
    rule?.kind === 'RETIME' &&
    rule.startMinutes !== null &&
    rule.endMinutes !== null
  ) {
    return {
      skipped: null,
      exceptionId: rule.id,
      retimed: true,
      startMinutes: rule.startMinutes,
      endMinutes: rule.endMinutes,
    };
  }
  if (!shift.worksOnHolidays && holidays.has(dayKey)) {
    return { ...normal(shift), skipped: 'HOLIDAY' };
  }
  return normal(shift);
}

function normal(shift: RecurringShift): DayResolution {
  return {
    skipped: null,
    exceptionId: null,
    retimed: false,
    startMinutes: shift.startMinutes,
    endMinutes: shift.endMinutes,
  };
}
