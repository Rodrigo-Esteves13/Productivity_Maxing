export const GRADE_AGGREGATIONS = [
  'AVERAGE',
  'BEST_OF',
  'DROP_LOWEST',
] as const;
export type GradeAggregationKind = (typeof GRADE_AGGREGATIONS)[number];

export const MAX_COMPONENT_NAME_LENGTH = 80;
export const MAX_ENTRY_LABEL_LENGTH = 80;
export const MAX_COMPONENTS_PER_AREA = 12;
export const MAX_ENTRIES_PER_COMPONENT = 200;
// Same ceiling as any program grade scale (0-20, 0-100, GPA...).
export const MAX_GRADE_VALUE = 100;

// Requests per minute limits (throttle) for the write routes.
export const GRADE_COMPONENT_CREATE_PER_MINUTE = 30;
export const GRADE_COMPONENT_UPDATE_PER_MINUTE = 60;
export const GRADE_ENTRY_WRITES_PER_MINUTE = 120;
