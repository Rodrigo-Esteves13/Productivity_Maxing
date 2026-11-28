export const TEACHER_NAME_MAX_LENGTH = 100;

// Writes (PUT/DELETE) per minute on the teacher note.
export const AREA_TEACHER_WRITES_PER_MINUTE = 60;

/** Teacher comparison key: trimmed, lowercase. */
export function teacherKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}
