import type { DateCertainty, Effort, Task } from '../types/models';
import { toDateKey, todayKey } from './dateKey';
import { formatTaskDate } from './timeFormat';
import { translateNow } from '../i18n/translate';

// Fixed values of the Effort/DateCertainty enums of schema.prisma, in the order
// they appear in the selects. Local lists (instead of coming from /tasks/meta
// through the form props) because they are schema enums, like Difficulty.
export const EFFORTS: readonly Effort[] = ['LIGHT', 'MODERATE', 'HEAVY', 'EXHAUSTIVE'];
export const DATE_CERTAINTIES: readonly DateCertainty[] = ['EXACT', 'APPROXIMATE', 'UNKNOWN', 'SURPRISE'];
export const DEFAULT_DATE_CERTAINTY: DateCertainty = 'EXACT';

// Effort from which it is worth warning on the cards (LIGHT/MODERATE
// are the norm and would only add noise).
const NOTABLE_EFFORTS: ReadonlySet<Effort> = new Set(['HEAVY', 'EXHAUSTIVE']);

// Same rule as FIRM_DATE_CERTAINTIES in the backend (task-readiness.util.ts):
// only EXACT and APPROXIMATE are real deadlines.
const FIRM_DATE_CERTAINTIES: ReadonlySet<DateCertainty> = new Set(['EXACT', 'APPROXIMATE']);

/** The task date is a real deadline (it can be overdue / be "today"). */
export function hasFirmDate(task: Pick<Task, 'dateCertainty'>): boolean {
  // Old response (cache, backend not yet updated) without the field = EXACT.
  return FIRM_DATE_CERTAINTIES.has(task.dateCertainty ?? DEFAULT_DATE_CERTAINTY);
}

/** Cannot be started yet: locked by hand or opens on a future day. */
export function isLocked(task: Pick<Task, 'isBlocked' | 'availableFrom'>, now: Date = new Date()): boolean {
  if (task.isBlocked) return true;
  return !!task.availableFrom && toDateKey(new Date(task.availableFrom)) > todayKey(now);
}

export function isNotableEffort(effort: Effort | null | undefined): effort is Effort {
  return !!effort && NOTABLE_EFFORTS.has(effort);
}

// Dates that are not shown: they are only a guess (kept for the plan).
const HIDDEN_DATE_LABEL: Partial<Record<DateCertainty, string>> = {
  UNKNOWN: 'readiness.badge.unknown',
  SURPRISE: 'readiness.badge.surprise',
};

/**
 * Deadline text of a task in any list: the normal date, "~ date" if
 * approximate, and "Date TBD"/"Surprise" (no date at all) when the date is only
 * a guess. Use this instead of formatTaskDate(task.date) on tasks.
 */
/** "Hand in 2 Nov" of a two-phase assignment, or null. */
export function formatHandIn(
  task: Pick<Task, 'submissionDate' | 'dateCertainty'>,
  lang?: string,
): string | null {
  if (!task.submissionDate || !hasFirmDate(task)) return null;
  return translateNow('twoPhase.handInShort', { date: formatTaskDate(task.submissionDate, lang) });
}

export function formatTaskDue(task: Pick<Task, 'date' | 'dateCertainty'>, lang?: string): string {
  const hiddenKey = HIDDEN_DATE_LABEL[task.dateCertainty];
  if (hiddenKey) return translateNow(hiddenKey);
  const date = formatTaskDate(task.date, lang);
  return task.dateCertainty === 'APPROXIMATE' ? `~ ${date}` : date;
}
