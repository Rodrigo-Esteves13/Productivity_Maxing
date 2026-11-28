// Change history of a task: compares the task before and after a
// PATCH and returns one row per changed field. Pure, no DB.

// Tracked fields (those the user recognizes as "I changed this"). Never
// rename: the name is stored in TaskChange.field and translated in the frontend.
export const TRACKED_TASK_FIELDS = [
  'title',
  'date',
  'progressStatus',
  'areaId',
  'weightPercentage',
  'targetGrade',
  'realGrade',
  'dateCertainty',
  'isBlocked',
  'availableFrom',
  'isPinned',
] as const;

export type TrackedTaskField = (typeof TRACKED_TASK_FIELDS)[number];

export type TaskSnapshot = Partial<
  Record<TrackedTaskField, string | number | boolean | Date | null>
>;

export interface TaskChangeRow {
  field: TrackedTaskField;
  fromValue: string | null;
  toValue: string | null;
}

// Long values (titles) are truncated: the history is for reading, not for
// storing the whole text.
export const CHANGE_VALUE_MAX = 200;

export function stringifyChangeValue(
  value: string | number | boolean | Date | null | undefined,
): string | null {
  if (value === null || value === undefined) return null;
  const text = value instanceof Date ? value.toISOString() : String(value);
  return text.slice(0, CHANGE_VALUE_MAX);
}

export function diffTaskFields(
  before: TaskSnapshot,
  after: TaskSnapshot,
): TaskChangeRow[] {
  const rows: TaskChangeRow[] = [];
  for (const field of TRACKED_TASK_FIELDS) {
    const from = stringifyChangeValue(before[field]);
    const to = stringifyChangeValue(after[field]);
    if (from !== to) rows.push({ field, fromValue: from, toValue: to });
  }
  return rows;
}
