// Task templates stored only in this browser (localStorage, see
// useTaskTemplates). They keep what repeats from task to task (Area, type,
// difficulty, effort, weight, checklist, repetition), never the date or the grade.
export const MAX_TASK_TEMPLATES = 30;
export const MAX_TEMPLATE_NAME_LENGTH = 60;
// Same limit as the form checklist (TaskForm cuts at 100 steps).
const MAX_CHECKLIST_LENGTH = 100 * 201;

// Form fields a template can carry. Closed list: whatever comes
// from localStorage outside it is ignored.
export const TEMPLATE_FIELDS = [
  'title',
  'type',
  'academicType',
  'difficulty',
  'effort',
  'priority',
  'areaId',
  'topics',
  'referenceLink',
  'notes',
  'targetGrade',
  'weightPercentage',
  'estimatedMinutes',
] as const;

export type TemplateField = (typeof TEMPLATE_FIELDS)[number];
const RECURRENCE_FREQUENCIES = ['', 'DAILY', 'WEEKLY', 'MONTHLY'] as const;

export interface TaskTemplate {
  id: string;
  name: string;
  fields: Partial<Record<TemplateField, string>>;
  checklist: string;
  recurrence: { frequency: (typeof RECURRENCE_FREQUENCIES)[number]; interval: string };
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

function sanitizeTemplate(raw: unknown): TaskTemplate | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.name !== 'string') return null;
  const name = raw.name.trim().slice(0, MAX_TEMPLATE_NAME_LENGTH);
  if (!name) return null;
  const rawFields = isRecord(raw.fields) ? raw.fields : {};
  const fields: TaskTemplate['fields'] = {};
  for (const key of TEMPLATE_FIELDS) {
    const value = rawFields[key];
    if (typeof value === 'string') fields[key] = value;
  }
  const rawRecurrence = isRecord(raw.recurrence) ? raw.recurrence : {};
  const frequency = RECURRENCE_FREQUENCIES.find((f) => f === rawRecurrence.frequency) ?? '';
  const interval = typeof rawRecurrence.interval === 'string' ? rawRecurrence.interval : '1';
  return {
    id: raw.id,
    name,
    fields,
    checklist: typeof raw.checklist === 'string' ? raw.checklist.slice(0, MAX_CHECKLIST_LENGTH) : '',
    recurrence: { frequency, interval },
  };
}

// Reads and validates what is stored (it may have been edited by hand or come from an
// old version): invalid entries are dropped, the rest stays.
export function parseStoredTemplates(raw: string | null): TaskTemplate[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(sanitizeTemplate)
      .filter((t): t is TaskTemplate => t !== null)
      .slice(0, MAX_TASK_TEMPLATES);
  } catch {
    return [];
  }
}

// Only the template fields, from the current form values.
export function pickTemplateFields(values: Record<string, unknown>): TaskTemplate['fields'] {
  const fields: TaskTemplate['fields'] = {};
  for (const key of TEMPLATE_FIELDS) {
    const value = values[key];
    if (typeof value === 'string' && value !== '') fields[key] = value;
  }
  return fields;
}

// Fields to apply to the form. An Area that no longer exists (deleted or
// hidden) is not applied, so the form does not end up with a ghost id.
export function templateFieldsFor(template: TaskTemplate, validAreaIds: Set<string>): TaskTemplate['fields'] {
  const { areaId, ...rest } = template.fields;
  return areaId && validAreaIds.has(areaId) ? { ...rest, areaId } : rest;
}
