import { DateCertainty, Prisma, ProgressStatus } from '@prisma/client';

// Dates that really are a deadline. UNKNOWN (not yet scheduled) and SURPRISE
// (may fall on any day) only store a guess in `date`, so they never
// become overdue, never appear in "Today" and postponing the guess does not
// count as procrastinating.
export const FIRM_DATE_CERTAINTIES: readonly DateCertainty[] = [
  DateCertainty.EXACT,
  DateCertainty.APPROXIMATE,
];

export function hasFirmDate(certainty: DateCertainty): boolean {
  return FIRM_DATE_CERTAINTIES.includes(certainty);
}

// Marker in the title of calendar events (Google, .ics feed): an unscheduled
// or surprise date is only a guess and must not look like a real deadline.
const CALENDAR_TITLE_PREFIX: Record<DateCertainty, string> = {
  EXACT: '',
  APPROXIMATE: '~ ',
  UNKNOWN: '(TBD) ',
  SURPRISE: '(?) ',
};

export function calendarTitle(
  title: string,
  certainty: DateCertainty | null | undefined,
): string {
  return `${CALENDAR_TITLE_PREFIX[certainty ?? DateCertainty.EXACT]}${title}`;
}

// Real deadlines only (regardless of blocking): "1 day left" reminders.
export const FIRM_DATE_WHERE = {
  dateCertainty: { in: [...FIRM_DATE_CERTAINTIES] },
} satisfies Prisma.TaskWhereInput;

// Filter for "this task has a real deadline and can be done": used by overdue
// items, by "Today" and (through those endpoints) by the agent rules. A blocked
// task cannot be overdue because it cannot even be started.
export const ACTIONABLE_DEADLINE_WHERE = {
  isBlocked: false,
  dateCertainty: { in: [...FIRM_DATE_CERTAINTIES] },
} satisfies Prisma.TaskWhereInput;

// Cannot be started yet: blocked or only opens on a future date.
export function isTaskLocked(
  task: { isBlocked: boolean; availableFrom: Date | null },
  now: Date = new Date(),
): boolean {
  return task.isBlocked || (!!task.availableFrom && task.availableFrom > now);
}

// State shown to the user: a locked (and not completed) task is NOT_STARTED.
export function effectiveProgressStatus(
  task: {
    progressStatus: ProgressStatus;
    isBlocked: boolean;
    availableFrom: Date | null;
  },
  now: Date = new Date(),
): ProgressStatus {
  return task.progressStatus !== ProgressStatus.COMPLETED &&
    isTaskLocked(task, now)
    ? ProgressStatus.NOT_STARTED
    : task.progressStatus;
}
