import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { formatClock } from '../../lib/timeFormat';
import type { AgendaItem } from '../../lib/agenda';
import { AGENDA_TONE_CLASSES, getAgendaTone } from '../../lib/agendaTone';
import { MONTH_CHIP_TONE_CLASSES, pinDeadlinesToClasses, type DeadlineChip } from '../../lib/monthAgenda';
import { CalendarXIcon, GraduationCapIcon, PencilIcon } from '../UI/Icons';
import type { ClassOccurrence, WorkShiftOccurrence } from '../../types/models';
import AttendanceToggle from './AttendanceToggle';
import { useI18n } from '../../i18n/useI18n';

interface WeekDayCellProps {
  label: string;
  dayOfMonth: number;
  isToday: boolean;
  deadlines: DeadlineChip[];
  items: AgendaItem[];
  // Classes that have started by this minute of the day can have attendance:
  // Infinity on a past day, the current time today, null on a future day.
  markableUntilMinutes?: number | null;
  onAttendanceChange?: (occurrence: ClassOccurrence, attended: boolean | null) => void;
  // Teacher absent / class cancelled (or undo).
  onCancelChange?: (occurrence: ClassOccurrence, cancelled: boolean) => void;
  // Opens the form to edit this class.
  onEditClass?: (occurrence: ClassOccurrence) => void;
  // Opens "change this shift" (day off, other time, vacation) on a weekly shift.
  onShiftClick?: (occurrence: WorkShiftOccurrence) => void;
  // Translated name of this day's national holiday.
  holidayName?: string;
}

interface AgendaEntryProps {
  item: AgendaItem;
  // Tests/submissions of this class (same course, same day).
  pinned?: DeadlineChip[];
  markableUntilMinutes: number | null;
  onAttendanceChange?: WeekDayCellProps['onAttendanceChange'];
  onCancelChange?: WeekDayCellProps['onCancelChange'];
  onEditClass?: WeekDayCellProps['onEditClass'];
  onShiftClick?: WeekDayCellProps['onShiftClick'];
}

// Deadline of a task, with the same colors as the monthly view (exams filled).
// Opens the task on the Tasks page, like the Dashboard eye.
function DeadlineEntry({ chip }: { chip: DeadlineChip }) {
  const { t } = useI18n();
  const title = chip.label ?? '';
  return (
    <Link
      to={`/tasks?open=${encodeURIComponent(chip.taskId)}`}
      title={t('common.openTaskNamed', { title })}
      className={`flex items-start gap-1 text-xs rounded-md px-2 py-1 pointer-coarse:min-h-11 pointer-coarse:items-center transition-colors hover:brightness-125 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
        MONTH_CHIP_TONE_CLASSES[chip.tone].chip
      }`}
    >
      {chip.tone === 'exam' && <GraduationCapIcon aria-hidden className="mt-px h-3 w-3 shrink-0" />}
      {/* 3 lines at most: the full title is in the link title. */}
      <span className={`min-w-0 font-medium leading-tight break-words line-clamp-3 ${chip.done ? 'line-through opacity-60' : ''}`}>
        {title}
      </span>
    </Link>
  );
}

const NO_PINNED: DeadlineChip[] = [];

// Deadline inside a class block: compact pill, the course is already
// written in the block. Exams filled, the rest outlined, like loose chips.
function PinnedDeadline({ chip }: { chip: DeadlineChip }) {
  const { t } = useI18n();
  const title = chip.label ?? '';
  const isExam = chip.tone === 'exam';
  return (
    <Link
      to={`/tasks?open=${encodeURIComponent(chip.taskId)}`}
      title={t('common.openTaskNamed', { title })}
      className={`inline-flex max-w-full items-center gap-1 rounded-full px-1.5 py-0.5 pointer-coarse:min-h-11 pointer-coarse:min-w-11 text-[11px] font-semibold leading-tight transition-colors hover:brightness-125 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
        isExam ? 'bg-violet-600 text-white' : 'border border-violet-500/60 bg-violet-950/60 text-violet-200'
      }`}
    >
      <GraduationCapIcon aria-hidden className="h-3 w-3 shrink-0" />
      <span className={`truncate ${chip.done ? 'line-through opacity-60' : ''}`}>{title}</span>
    </Link>
  );
}

function AgendaEntry({
  item,
  pinned = NO_PINNED,
  markableUntilMinutes,
  onAttendanceChange,
  onCancelChange,
  onEditClass,
  onShiftClick,
}: AgendaEntryProps) {
  const { t } = useI18n();
  const tone = AGENDA_TONE_CLASSES[getAgendaTone(item)];
  const time = `${formatClock(item.startMinutes)}-${formatClock(item.endMinutes)}`;

  if (item.kind === 'class') {
    const { subject, location } = item.occurrence;
    const isCancelled = item.occurrence.cancelled === true;
    const canMark =
      !isCancelled &&
      Boolean(onAttendanceChange) &&
      markableUntilMinutes !== null &&
      item.startMinutes <= markableUntilMinutes;
    const hasPinned = pinned.length > 0;
    const cancelLabel = t(isCancelled ? 'classCancel.undo' : 'classCancel.mark', { subject });
    return (
      <div
        className={`text-xs rounded-md px-2 py-1.5 ${
          isCancelled ? 'border border-dashed border-neutral-700 bg-transparent' : tone.card
        } ${hasPinned ? 'ring-1 ring-violet-500/70' : ''} ${!isCancelled && item.occurrence.attended === false ? 'opacity-60' : ''}`}
      >
        {/* Assessment of this class at the top of the block: a single card instead of
            a loose chip plus the class, which looked like two events. */}
        {hasPinned && (
          <div className="mb-1 flex flex-wrap gap-1">
            {pinned.map((chip) => (
              <PinnedDeadline key={chip.id} chip={chip} />
            ))}
          </div>
        )}
        {/* 2 lines at most, with hyphenation: long course names
            broke letter by letter. The full name is in the title. */}
        <p
          title={subject}
          className={`font-medium leading-snug hyphens-auto line-clamp-2 ${
            isCancelled ? 'text-neutral-400 line-through' : tone.title
          }`}
        >
          {subject}
        </p>
        <p className={`${isCancelled ? 'text-neutral-500' : tone.meta} mt-0.5 leading-tight tabular-nums`}>
          {isCancelled ? t('classCancel.label') : time}
          {!isCancelled && location ? ` · ${location}` : ''}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-1">
          {canMark && (
            <AttendanceToggle
              subject={subject}
              attended={item.occurrence.attended}
              onChange={(attended) => onAttendanceChange?.(item.occurrence, attended)}
            />
          )}
          {onCancelChange && (
            <button
              type="button"
              aria-pressed={isCancelled}
              aria-label={cancelLabel}
              title={cancelLabel}
              onClick={() => onCancelChange(item.occurrence, !isCancelled)}
              className={`flex h-6 w-6 pointer-coarse:h-11 pointer-coarse:w-11 items-center justify-center rounded border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                isCancelled
                  ? 'border-amber-600 bg-amber-900/50 text-amber-200'
                  : 'border-neutral-700 text-neutral-500 hover:text-white'
              }`}
            >
              <CalendarXIcon className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          {onEditClass && (
            <button
              type="button"
              aria-label={t('ux4sched.class.editNamed', { subject })}
              title={t('ux4sched.class.editNamed', { subject })}
              onClick={() => onEditClass(item.occurrence)}
              className="flex h-6 w-6 pointer-coarse:h-11 pointer-coarse:w-11 items-center justify-center rounded border border-neutral-700 text-neutral-500 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
            >
              <PencilIcon className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    );
  }

  const isEvent = getAgendaTone(item) === 'event';
  const shift = item.occurrence;
  const name = shift.label ?? t(isEvent ? 'schedule.fallback.event' : 'schedule.fallback.work');
  const skipped = shift.skipped ?? null;
  const body = (
    <>
      <p
        className={`font-medium leading-snug hyphens-auto line-clamp-2 ${
          skipped ? 'text-neutral-400 line-through' : tone.title
        }`}
      >
        {name}
      </p>
      <p className={`${skipped ? 'text-neutral-500' : tone.meta} mt-0.5 leading-tight tabular-nums`}>
        {skipped === 'HOLIDAY'
          ? t('shiftChange.badge.holiday')
          : skipped === 'OFF'
            ? t('shiftChange.badge.off')
            : time}
        {shift.retimed && !skipped && <span className="ml-1">{t('shiftChange.badge.changed')}</span>}
      </p>
    </>
  );
  const boxClass = `block w-full text-left text-xs rounded-md px-2 py-1.5 pointer-coarse:min-h-11 ${
    skipped ? 'border border-dashed border-neutral-700 bg-transparent' : tone.card
  }`;
  // Only weekly shifts have exceptions; a one-off is edited in the commitments.
  if (onShiftClick && shift.isRecurring) {
    return (
      <button
        type="button"
        onClick={() => onShiftClick(shift)}
        title={t('shiftChange.open', { label: name })}
        aria-haspopup="dialog"
        className={`${boxClass} transition-colors hover:brightness-125 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500`}
      >
        {body}
      </button>
    );
  }
  return <div className={boxClass}>{body}</div>;
}

// A day of the weekly grid: loose deadlines first, then classes and shifts
// mixed in time order. Deadlines of a course with a class that day
// go inside the class block (see pinDeadlinesToClasses).
export default function WeekDayCell({
  label,
  dayOfMonth,
  isToday,
  deadlines,
  items,
  markableUntilMinutes = null,
  onAttendanceChange,
  onCancelChange,
  onEditClass,
  onShiftClick,
  holidayName,
}: WeekDayCellProps) {
  const { byClassId, loose } = useMemo(() => pinDeadlinesToClasses(deadlines, items), [deadlines, items]);
  return (
    <div
      className={`rounded-lg border p-2 min-h-[8rem] min-w-0 ${
        isToday ? 'border-violet-600/60 bg-violet-950/20' : 'border-neutral-800 bg-neutral-950/30'
      }`}
    >
      {/* Small weekday, highlighted number (violet pill today). */}
      <p className="mb-2 flex items-center justify-between gap-1 px-0.5">
        <span className={`text-xs font-medium uppercase tracking-wide ${isToday ? 'text-violet-300' : 'text-neutral-500'}`}>
          {label}
        </span>
        <span
          className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-sm font-semibold tabular-nums ${
            isToday ? 'bg-violet-600 text-white' : 'text-neutral-200'
          }`}
        >
          {dayOfMonth}
        </span>
      </p>
      {holidayName && (
        <p className="-mt-1 mb-2 px-0.5 text-[11px] font-medium leading-tight text-amber-300">{holidayName}</p>
      )}
      <div className="space-y-1.5">
        {loose.map((chip) => (
          <DeadlineEntry key={chip.id} chip={chip} />
        ))}
        {items.map((item) => (
          <AgendaEntry
            key={`${item.kind}-${item.id}`}
            item={item}
            pinned={byClassId.get(item.id)}
            markableUntilMinutes={markableUntilMinutes}
            onAttendanceChange={onAttendanceChange}
            onCancelChange={onCancelChange}
            onEditClass={onEditClass}
            onShiftClick={onShiftClick}
          />
        ))}
      </div>
    </div>
  );
}
