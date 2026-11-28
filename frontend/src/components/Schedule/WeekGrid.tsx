import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSchedule } from '../../hooks/useSchedule';
import { useWorkShiftRange } from '../../hooks/useWorkShiftRange';
import LinesSkeleton from '../UI/LinesSkeleton';
import ErrorState from '../UI/ErrorState';
import EmptyState from '../UI/EmptyState';
import type { ClassOccurrence, Task, WorkShiftOccurrence } from '../../types/models';
import { toDateKey } from '../../lib/dateKey';
import { mergeAgenda } from '../../lib/agenda';
import { buildDeadlineChips, type DeadlineChip } from '../../lib/monthAgenda';
import { weekdayLabel } from '../../lib/timeFormat';
import { todayUtcAnchored } from '../../lib/weekDates';
import { minutesSinceMidnight } from '../../lib/todayOverview';
import { groupByKey } from '../../lib/groupByKey';
import { useFeedback } from '../../context/useFeedback';
import WeekDayCell from './WeekDayCell';
import ShiftChangeModal from './ShiftChangeModal';
import { ptHolidayOn } from '../../lib/ptHolidays';
import AgendaLegend from './AgendaLegend';
import { useI18n } from '../../i18n/useI18n';
import Card from '../UI/Card';
import ToolbarButton from '../UI/ToolbarButton';

const NO_DEADLINES: DeadlineChip[] = [];

// In the app language, not the browser one (before it gave "Oct 26" with the app in PT).
function formatRangeLabel(start: Date, end: Date, locale: string): string {
  const fmt = (d: Date) =>
    d.toLocaleDateString(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return `${fmt(start)} - ${fmt(end)}`;
}

interface WeekGridProps {
  // Changes whenever a schedule import finishes (see Schedule.tsx).
  // useSchedule owns its own fetch, it only needs an external
  // signal to know the request is worth repeating.
  refreshKey: number;
  // Day whose week opens first (e.g. the day clicked in the monthly view).
  initialDate?: Date;
  // Week/Month button, drawn next to navigation.
  viewToggle?: ReactNode;
  // Called after saving an attendance (the attendance summary refetches).
  onAttendanceChanged?: () => void;
  // Shift changed: the page refreshes grid and dependents and asks whether Google
  // Calendar should be updated.
  onScheduleChanged?: () => void;
  // Class cancelled (or undone): the grid already shows the result, only the
  // cards that count class hours and Google Calendar need to know.
  onCancellationChanged?: () => void;
  // Task deadlines, loaded once by the page.
  tasks: Task[];
  // Opens the form to edit a class.
  onEditClass?: (occurrence: ClassOccurrence) => void;
}

export default function WeekGrid({
  refreshKey,
  initialDate,
  viewToggle,
  onAttendanceChanged,
  onScheduleChanged,
  onCancellationChanged,
  tasks,
  onEditClass,
}: WeekGridProps) {
  const { t, lang } = useI18n();
  const { notify } = useFeedback();
  const {
    weekStart,
    weekEnd,
    occurrences,
    isLoading,
    error,
    refetch,
    goToPreviousWeek,
    goToNextWeek,
    goToCurrentWeek,
    setAttendance,
    setCancelled,
  } = useSchedule(initialDate);
  const [changingShift, setChangingShift] = useState<WorkShiftOccurrence | null>(null);

  const handleAttendance = useCallback(
    async (occurrence: ClassOccurrence, attended: boolean | null) => {
      const saved = await setAttendance(occurrence, attended);
      if (saved) onAttendanceChanged?.();
      else notify(t('attendance.failed'), 'error');
    },
    [setAttendance, onAttendanceChanged, notify, t],
  );

  const handleCancelled = useCallback(
    async (occurrence: ClassOccurrence, cancelled: boolean) => {
      const saved = await setCancelled(occurrence, cancelled);
      if (!saved) {
        notify(t('classCancel.failed'), 'error');
        return;
      }
      notify(t(cancelled ? 'classCancel.done' : 'classCancel.undone', { subject: occurrence.subject }), 'success');
      onAttendanceChanged?.();
      onCancellationChanged?.();
    },
    [setCancelled, notify, t, onAttendanceChanged, onCancellationChanged],
  );

  useEffect(() => {
    if (refreshKey > 0) void refetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- we only want to react to refreshKey, refetch is always up to date
  }, [refreshKey]);

  const shiftOccurrences = useWorkShiftRange(
    toDateKey(weekStart),
    toDateKey(weekEnd),
    refreshKey,
    true,
  );
  // Deadlines are best-effort, like shifts: if they fail the class grid
  // still appears (the monthly view is what shows the error).
  const deadlinesByDay = useMemo(() => buildDeadlineChips(tasks), [tasks]);

  // Manual memo: the eslint-disable of the effect above may make React Compiler
  // skip this component.
  const shiftsByDay = useMemo(() => groupByKey(shiftOccurrences, (shift) => shift.date), [shiftOccurrences]);

  const days = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) => {
        const date = new Date(weekStart);
        date.setUTCDate(date.getUTCDate() + i);
        return date;
      }),
    [weekStart],
  );

  const occurrencesByDay = useMemo(
    () => groupByKey(occurrences, (occ) => occ.date.slice(0, 10)),
    [occurrences],
  );

  const todayKey = toDateKey(todayUtcAnchored());
  const holidayName = (key: string): string | undefined => {
    const holiday = ptHolidayOn(key);
    return holiday ? t(`holiday.${holiday.key}`) : undefined;
  };
  const nowMinutes = minutesSinceMidnight(new Date());
  // Only classes that already started can have attendance (see WeekDayCell).
  const markableUntil = (key: string): number | null =>
    key < todayKey ? Number.POSITIVE_INFINITY : key === todayKey ? nowMinutes : null;

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        {/* The "Schedule" title is already in the page header: here only the week. */}
        <h2 className="text-lg font-semibold tabular-nums text-white">{formatRangeLabel(weekStart, weekEnd, lang)}</h2>
        <div className="flex flex-wrap items-center gap-2">
          {viewToggle}
          <ToolbarButton tone="muted" size="md" onClick={goToPreviousWeek}>
            {t('ui.prev')}
          </ToolbarButton>
          <ToolbarButton tone="muted" size="md" onClick={goToCurrentWeek}>
            {t('ui.today')}
          </ToolbarButton>
          <ToolbarButton tone="muted" size="md" onClick={goToNextWeek}>
            {t('ui.next')}
          </ToolbarButton>
        </div>
      </div>

      {isLoading && <LinesSkeleton lines={6} />}
      {!isLoading && error && <ErrorState message={error} onRetry={() => void refetch()} />}

      {!isLoading && !error && (
        // 1 column on phones, 2 on medium screens and 7 only on wide screens:
        // 7 columns at 640px left each day with ~80px and the text cut.
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-3">
          {days.map((date) => {
            const key = toDateKey(date);
            return (
              <WeekDayCell
                key={key}
                label={weekdayLabel(date.getUTCDay(), lang)}
                dayOfMonth={date.getUTCDate()}
                isToday={key === todayKey}
                deadlines={deadlinesByDay.get(key) ?? NO_DEADLINES}
                items={mergeAgenda(occurrencesByDay.get(key) ?? [], shiftsByDay.get(key) ?? [])}
                markableUntilMinutes={markableUntil(key)}
                onAttendanceChange={handleAttendance}
                onCancelChange={handleCancelled}
                onEditClass={onEditClass}
                onShiftClick={setChangingShift}
                holidayName={holidayName(key)}
              />
            );
          })}
        </div>
      )}

      {!isLoading && !error && occurrences.length === 0 && shiftOccurrences.length === 0 && (
        <EmptyState variant="inline" message={t('ux4sched.week.empty')} />
      )}

      {!isLoading && !error && <AgendaLegend />}

      {changingShift && (
        <ShiftChangeModal
          occurrence={changingShift}
          onClose={() => setChangingShift(null)}
          onChanged={() => onScheduleChanged?.()}
        />
      )}
    </Card>
  );
}
