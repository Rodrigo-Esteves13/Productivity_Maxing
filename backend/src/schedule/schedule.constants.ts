// Per-minute request limits of ScheduleController.
// .ics import: up to ~1000 upserts per request.
export const SCHEDULE_IMPORT_PER_MINUTE = 5;
// Commute estimate: each request hits the Google Distance Matrix (paid).
export const SCHEDULE_COMMUTE_PER_MINUTE = 5;
// Creating, editing and deleting a class by hand.
export const SCHEDULE_CLASS_WRITES_PER_MINUTE = 30;

// Classes created by hand: the externalUid carries this prefix so the .ics import
// never treats them as "old" and deletes them.
export const MANUAL_CLASS_UID_PREFIX = 'manual-';
export const CLASS_SUBJECT_MAX = 200;
export const CLASS_LOCATION_MAX = 100;
export const CLASS_PROFESSOR_MAX = 150;
export const CLASS_MAX_START_MINUTES = 1439;
export const CLASS_MAX_END_MINUTES = 1440;
