import { formatClock, formatDayLabel, weekdayLabel } from '../../../lib/timeFormat';
import type { WorkShift } from '../../../types/models';
import { translateNow } from '../../../i18n/translate';
import { todayKey } from '../../../lib/dateKey';

export { weekdayLabel };

// Monday first (like WeekGrid), but the value is the JS dayOfWeek (0=Sun).

export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0].map((value) => ({
  value,
  get label() {
    return weekdayLabel(value);
  },
}));

// "Sat, Sun" from the values 0-6, in Mon..Sun order.
export function describeDaysOff(daysOff: readonly number[]): string {
  return WEEKDAYS.filter((d) => daysOff.includes(d.value))
    .map((d) => d.label)
    .join(', ');
}

export function describeShift(shift: WorkShift): string {
  const when =
    shift.dayOfWeek !== null
      ? translateNow('shift.everyWeekday', { day: weekdayLabel(shift.dayOfWeek) })
      : shift.date
        ? formatDayLabel(shift.date.slice(0, 10))
        : '';
  const time = `${formatClock(shift.startMinutes)}-${formatClock(shift.endMinutes)}`;
  // Only worth saying when it starts if it has not started yet.
  const startsKey = shift.dayOfWeek !== null && shift.startsOn ? shift.startsOn.slice(0, 10) : null;
  return startsKey && startsKey > todayKey()
    ? `${when} · ${time} · ${translateNow('shift.startsOnLine', { date: formatDayLabel(startsKey) })}`
    : `${when} · ${time}`;
}
