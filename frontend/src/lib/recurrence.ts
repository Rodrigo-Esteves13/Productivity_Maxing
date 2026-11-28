import type { RecurrenceFrequency, Task } from '../types/models';
import { translateNow } from '../i18n/translate';

export interface RecurrenceValue {
  frequency: '' | RecurrenceFrequency;
  interval: string; // numero como texto (input)
  until: string; // "YYYY-MM-DD" or ''
}

export const EMPTY_RECURRENCE: RecurrenceValue = { frequency: '', interval: '1', until: '' };

// getters: read in the current language (e.g. "day(s)" in the repeat selector).
export const RECURRENCE_UNIT: Record<RecurrenceFrequency, string> = {
  get DAILY() { return translateNow('recurrence.unitDaily'); },
  get WEEKLY() { return translateNow('recurrence.unitWeekly'); },
  get MONTHLY() { return translateNow('recurrence.unitMonthly'); },
};

const MAX_RECURRENCE_INTERVAL = 365;

export function recurrenceFromTask(task: Task): RecurrenceValue {
  return {
    frequency: task.recurrenceFrequency ?? '',
    interval: String(task.recurrenceInterval ?? 1),
    until: task.recurrenceUntil ? task.recurrenceUntil.split('T')[0] : '',
  };
}

// Fields for the POST/PATCH body. `forEdit`: in PATCH null must be sent
// to TURN OFF repetition; on creation without repetition nothing is sent.
export function recurrencePayload(value: RecurrenceValue, forEdit: boolean) {
  if (!value.frequency) {
    return forEdit ? { recurrenceFrequency: null, recurrenceUntil: null } : {};
  }
  const interval = Math.min(MAX_RECURRENCE_INTERVAL, Math.max(1, Math.floor(Number(value.interval)) || 1));
  return {
    recurrenceFrequency: value.frequency,
    recurrenceInterval: interval,
    recurrenceUntil: value.until ? `${value.until}T00:00:00.000Z` : forEdit ? null : undefined,
  };
}

// Short text for badge/detail: "Repeats every 2 weeks".
export function recurrenceLabel(task: Pick<Task, 'recurrenceFrequency' | 'recurrenceInterval'>): string | null {
  if (!task.recurrenceFrequency) return null;
  const interval = task.recurrenceInterval ?? 1;
  const freq = task.recurrenceFrequency;
  return interval === 1
    ? translateNow(`recurrence.every.${freq}`)
    : translateNow(`recurrence.everyN.${freq}`, { n: interval });
}
