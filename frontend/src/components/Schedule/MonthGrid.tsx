import { useState, type ReactNode } from 'react';
import { useMonthAgenda } from '../../hooks/useMonthAgenda';
import type { ScheduleTasksState } from '../../hooks/useScheduleTasks';
import LinesSkeleton from '../UI/LinesSkeleton';
import ErrorState from '../UI/ErrorState';
import { toDateKey } from '../../lib/dateKey';
import { todayUtcAnchored } from '../../lib/weekDates';
import { weekdayLabel } from '../../lib/timeFormat';
import { MONTH_CHIP_TONE_CLASSES, chipTones, type MonthChip } from '../../lib/monthAgenda';
import { useI18n } from '../../i18n/useI18n';
import MonthDayCell from './MonthDayCell';
import MonthDayDetail from './MonthDayDetail';
import AgendaLegend from './AgendaLegend';
import Card from '../UI/Card';
import ToolbarButton from '../UI/ToolbarButton';

// getUTCDay() from Monday to Sunday, in column order.
const WEEKDAY_COLUMNS = [1, 2, 3, 4, 5, 6, 0];
const NO_CHIPS: MonthChip[] = [];

// Day number in the dot grid: a day with an exam is filled (the highlight
// that matters in exam season), today only changes color.
function dayNumberClass(hasExam: boolean, isToday: boolean): string {
  if (hasExam) return 'bg-violet-600 font-semibold text-white';
  if (isToday) return 'font-semibold text-violet-300';
  return 'text-neutral-300';
}

interface MonthGridProps {
  // Same signal as WeekGrid: changes after an import or editing shifts.
  refreshKey: number;
  // Day that decides the month shown when the view opens.
  initialDate: Date;
  // Week/Month button, drawn in the header next to navigation.
  viewToggle: ReactNode;
  onOpenWeek: (date: Date) => void;
  // Task deadlines, loaded once by the page.
  scheduleTasks: ScheduleTasksState;
}

// Monthly view of Schedule: deadlines (exams highlighted), classes and shifts.
// On sm+ screens each day shows chips with "+N"; on phones the grid only
// has dots per type and the list of the chosen day appears below.
export default function MonthGrid({ refreshKey, initialDate, viewToggle, onOpenWeek, scheduleTasks }: MonthGridProps) {
  const { t, lang } = useI18n();
  const {
    monthStart,
    days,
    chipsByDay,
    isLoading,
    error,
    goToPreviousMonth,
    goToNextMonth,
    goToCurrentMonth,
  } = useMonthAgenda(initialDate, refreshKey, scheduleTasks);
  // Day tapped on the phone, tied to the month where it was tapped: on changing
  // month it goes back to today (or day 1) instead of staying on an edge day.
  const [picked, setPicked] = useState<{ monthKey: string; dayKey: string } | null>(null);

  const todayKey = toDateKey(todayUtcAnchored());
  const monthKey = toDateKey(monthStart);
  const pickedKey = picked?.monthKey === monthKey ? picked.dayKey : null;
  const monthDays = days.filter((day) => day.inMonth);
  // Day chosen on the phone: the tapped one, else today, else day 1.
  const selectedDay =
    days.find((day) => day.key === pickedKey) ??
    monthDays.find((day) => day.key === todayKey) ??
    monthDays[0];
  const isMonthEmpty = monthDays.every((day) => !chipsByDay.has(day.key));
  // "outubro de 2026" -> "Outubro de 2026". Only the first letter:
  // CSS `capitalize` would also capitalize "De".
  const monthName = new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    monthStart,
  );
  const monthTitle = monthName.charAt(0).toLocaleUpperCase(lang) + monthName.slice(1);

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        {/* The "Schedule" title is already in the page header: here only the month. */}
        <h2 className="text-lg font-semibold capitalize text-white">{monthTitle}</h2>
        <div className="flex flex-wrap items-center gap-2">
          {viewToggle}
          <ToolbarButton tone="muted" size="md" onClick={goToPreviousMonth}>
            {t('ui.prev')}
          </ToolbarButton>
          <ToolbarButton tone="muted" size="md" onClick={goToCurrentMonth}>
            {t('ui.today')}
          </ToolbarButton>
          <ToolbarButton tone="muted" size="md" onClick={goToNextMonth}>
            {t('ui.next')}
          </ToolbarButton>
        </div>
      </div>

      {isLoading && <LinesSkeleton lines={6} />}
      {!isLoading && error && <ErrorState message={error} />}

      {!isLoading && !error && (
        <>
          <div className="grid grid-cols-7 gap-1 sm:gap-1.5 mb-1" aria-hidden>
            {WEEKDAY_COLUMNS.map((dayOfWeek) => (
              <p key={dayOfWeek} className="truncate text-center text-[11px] font-medium text-neutral-500" title={weekdayLabel(dayOfWeek, lang)}>
                {weekdayLabel(dayOfWeek, lang)}
              </p>
            ))}
          </div>

          <div className="hidden sm:grid grid-cols-7 gap-1.5">
            {days.map((day) => (
              <MonthDayCell
                key={day.key}
                day={day}
                chips={chipsByDay.get(day.key) ?? NO_CHIPS}
                isToday={day.key === todayKey}
                onOpenWeek={onOpenWeek}
              />
            ))}
          </div>

          <div className="grid sm:hidden grid-cols-7 gap-1">
            {days.map((day) => {
              const chips = chipsByDay.get(day.key) ?? NO_CHIPS;
              const hasExam = chips.some((chip) => chip.tone === 'exam');
              const isSelected = day.key === selectedDay?.key;
              const isToday = day.key === todayKey;
              return (
                <button
                  key={day.key}
                  type="button"
                  onClick={() => setPicked({ monthKey, dayKey: day.key })}
                  aria-pressed={isSelected}
                  className={`flex min-w-0 flex-col items-center gap-1 rounded-md py-1.5 pointer-coarse:min-h-11 ${
                    isSelected ? 'bg-neutral-800 ring-1 ring-violet-500' : 'hover:bg-neutral-800/60'
                  } ${day.inMonth ? '' : 'opacity-40'}`}
                >
                  <span className={`min-w-[1.5rem] rounded-full px-1 text-center text-xs ${dayNumberClass(hasExam, isToday)}`}>
                    {day.date.getUTCDate()}
                  </span>
                  <span className="flex h-1.5 items-center gap-0.5" aria-hidden>
                    {chipTones(chips).map((tone) => (
                      <span key={tone} className={`h-1.5 w-1.5 rounded-full ${MONTH_CHIP_TONE_CLASSES[tone].dot}`} />
                    ))}
                  </span>
                </button>
              );
            })}
          </div>

          {selectedDay && (
            <div className="sm:hidden">
              <MonthDayDetail
                day={selectedDay}
                chips={chipsByDay.get(selectedDay.key) ?? NO_CHIPS}
                onOpenWeek={onOpenWeek}
              />
            </div>
          )}

          {isMonthEmpty && <p className="mt-3 text-xs text-neutral-500">{t('schedule.month.empty')}</p>}

          <AgendaLegend />
        </>
      )}
    </Card>
  );
}
