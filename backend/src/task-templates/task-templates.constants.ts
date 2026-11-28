export const MAX_TASK_TEMPLATES_PER_USER = 30;
// Room for the one-time migration of a full local list (30) plus normal use.
export const TASK_TEMPLATE_WRITES_PER_MINUTE = 60;

// Matches TaskTemplate.name (VarChar(60)) and the frontend input limit.
export const TEMPLATE_NAME_MAX_LENGTH = 60;
// 100 checklist steps of 200 characters plus the line breaks.
export const TEMPLATE_CHECKLIST_MAX_LENGTH = 100 * 201;

// Same limits as the matching CreateTaskDto fields.
export const TEMPLATE_TITLE_MAX_LENGTH = 200;
export const TEMPLATE_KEY_MAX_LENGTH = 100;
export const TEMPLATE_TEXT_MAX_LENGTH = 5000;
export const TEMPLATE_LINK_MAX_LENGTH = 2048;
// Numeric inputs are stored as typed (text).
export const TEMPLATE_NUMBER_MAX_LENGTH = 20;

// '' = the template does not repeat.
export const TEMPLATE_RECURRENCE_FREQUENCIES = [
  '',
  'DAILY',
  'WEEKLY',
  'MONTHLY',
] as const;
