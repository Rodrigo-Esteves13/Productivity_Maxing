import type { ClassOccurrence, Task, WorkShiftOccurrence } from '../types/models';
import { mergeAgenda, type AgendaItem } from './agenda';
import { AGENDA_TONE_CLASSES, AGENDA_TONE_LABEL_KEY, getAgendaTone, type AgendaTone } from './agendaTone';
import { formatClock } from './timeFormat';
import { hasFirmDate } from './taskReadiness';
import { matchesAreaName } from './subjectMatch';
import { translateNow } from '../i18n/translate';

// Month view of the timetable: each day becomes a list of "chips". Task
// deadlines come first (tests and exams at the top, they are what matters in
// exam season), then classes and shifts by time, as in the weekly grid.
export type MonthChipTone = 'exam' | 'deadline' | AgendaTone;

export interface MonthChip {
  id: string;
  tone: MonthChipTone;
  // Task title, class subject or shift name. null = the default text
  // of the tone (see MONTH_CHIP_FALLBACK_KEY).
  label: string | null;
  // "09:00-10:30" for classes and shifts, null for deadlines.
  time: string | null;
  done: boolean;
  taskId: string | null;
}

// Deadline chip: always has the task it came from (to open it) and the
// course, to attach it to the class of that course on the same day.
export type DeadlineChip = MonthChip & { taskId: string; areaName: string | null };

// Order of the legend and of the dots on mobile.
export const MONTH_CHIP_TONES: MonthChipTone[] = ['exam', 'deadline', 'class', 'work', 'event'];

const agendaToneChip = (tone: AgendaTone) => ({
  chip: `${AGENDA_TONE_CLASSES[tone].card} ${AGENDA_TONE_CLASSES[tone].title}`,
  dot: AGENDA_TONE_CLASSES[tone].dot,
});

export const MONTH_CHIP_TONE_CLASSES: Record<MonthChipTone, { chip: string; dot: string }> = {
  exam: {
    chip: 'bg-violet-600 border border-violet-500 text-white font-semibold',
    dot: 'bg-violet-600 ring-1 ring-violet-300',
  },
  deadline: {
    chip: 'bg-violet-950/40 border border-violet-800/50 text-violet-200',
    dot: 'bg-violet-400',
  },
  class: agendaToneChip('class'),
  work: agendaToneChip('work'),
  event: agendaToneChip('event'),
};

export const MONTH_CHIP_LABEL_KEY: Record<MonthChipTone, string> = {
  exam: 'schedule.month.legend.exam',
  deadline: 'schedule.month.legend.deadline',
  ...AGENDA_TONE_LABEL_KEY,
};

export const MONTH_CHIP_FALLBACK_KEY: Partial<Record<MonthChipTone, string>> = {
  work: 'schedule.fallback.work',
  event: 'schedule.fallback.event',
};

const COMPLETED_STATUS: Task['progressStatus'] = 'COMPLETED';

function pushTo<T>(map: Map<string, T[]>, key: string, value: T) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function taskChip(task: Task): DeadlineChip {
  return {
    id: `task-${task.id}`,
    tone: task.academicTypeIsEvent ? 'exam' : 'deadline',
    label: task.title,
    time: null,
    done: task.progressStatus === COMPLETED_STATUS,
    taskId: task.id,
    areaName: task.area?.name ?? null,
  };
}

// Exams first, then what is still pending. sort() is stable, so the
// rest stays in the backend order (sortOrder, date).
const deadlineRank = (chip: MonthChip) => (chip.tone === 'exam' ? 0 : 2) + (chip.done ? 1 : 0);

/**
 * Deadlines per day ("YYYY-MM-DD"), already sorted. Also used by the weekly
 * grid, which shows classes and shifts in more detail but the same deadlines.
 */
export function buildDeadlineChips(tasks: Task[]): Map<string, DeadlineChip[]> {
  const result = new Map<string, DeadlineChip[]>();
  // Guesses (unscheduled/surprise date) do not occupy a day in the calendar.
  for (const task of tasks) {
    if (!hasFirmDate(task)) continue;
    pushTo(result, task.date.slice(0, 10), taskChip(task));
    // Two phase work: the submission also occupies its day.
    if (task.submissionDate) {
      pushTo(result, task.submissionDate.slice(0, 10), {
        ...taskChip(task),
        id: `handin-${task.id}`,
        tone: 'deadline',
        label: translateNow('twoPhase.handInChip', { title: task.title }),
      });
    }
  }
  for (const chips of result.values()) chips.sort((a, b) => deadlineRank(a) - deadlineRank(b));
  return result;
}

export interface PinnedDeadlines {
  // Deadlines that go inside a class block, by class id.
  byClassId: Map<string, DeadlineChip[]>;
  // The rest (no course or no class of that course that day), loose at the top.
  loose: DeadlineChip[];
}

/**
 * A test or presentation on the day of a class of the same course is almost
 * always done in that class: instead of two separate cards, the deadline goes
 * inside the class block. With several classes of the course in the day it
 * stays in the first (items already come by time, see mergeAgenda).
 */
export function pinDeadlinesToClasses(deadlines: DeadlineChip[], items: AgendaItem[]): PinnedDeadlines {
  const byClassId = new Map<string, DeadlineChip[]>();
  const loose: DeadlineChip[] = [];
  for (const chip of deadlines) {
    const areaName = chip.areaName;
    const host = areaName
      ? items.find((item) => item.kind === 'class' && matchesAreaName(item.occurrence.subject, areaName))
      : undefined;
    if (host) pushTo(byClassId, host.id, chip);
    else loose.push(chip);
  }
  return { byClassId, loose };
}

/** Chips per day ("YYYY-MM-DD"). Empty days do not appear in the map. */
export function buildMonthAgenda(
  tasks: Task[],
  classes: ClassOccurrence[],
  shifts: WorkShiftOccurrence[],
): Map<string, MonthChip[]> {
  const deadlinesByDay = buildDeadlineChips(tasks);
  const classesByDay = new Map<string, ClassOccurrence[]>();
  for (const occ of classes) pushTo(classesByDay, occ.date.slice(0, 10), occ);
  const shiftsByDay = new Map<string, WorkShiftOccurrence[]>();
  for (const shift of shifts) pushTo(shiftsByDay, shift.date, shift);

  const keys = new Set([...deadlinesByDay.keys(), ...classesByDay.keys(), ...shiftsByDay.keys()]);
  const result = new Map<string, MonthChip[]>();
  for (const key of keys) {
    const deadlines = deadlinesByDay.get(key) ?? [];
    const agenda = mergeAgenda(classesByDay.get(key) ?? [], shiftsByDay.get(key) ?? []).map(
      (item): MonthChip => ({
        id: `${item.kind}-${item.id}`,
        tone: getAgendaTone(item),
        label: item.kind === 'class' ? item.occurrence.subject : item.occurrence.label,
        time: `${formatClock(item.startMinutes)}-${formatClock(item.endMinutes)}`,
        done: false,
        taskId: null,
      }),
    );
    result.set(key, [...deadlines, ...agenda]);
  }
  return result;
}

/** Tones present in a day, in legend order (one dot per tone on mobile). */
export function chipTones(chips: MonthChip[]): MonthChipTone[] {
  const present = new Set(chips.map((chip) => chip.tone));
  return MONTH_CHIP_TONES.filter((tone) => present.has(tone));
}
