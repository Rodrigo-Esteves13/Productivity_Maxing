// Cap of ids per request in bulk task operations (status, effort,
// reschedule, delete). Generous for a manual selection, small enough
// that a single request does not hammer the DB with an unbounded IN (...). The frontend
// has the same value in frontend/src/api/tasksService.ts (BULK_TASK_BATCH_SIZE).
export const TASK_BULK_MAX = 200;

// Requests per minute to the Excel/CSV import: up to 500 rows per request, the
// most expensive endpoint of the controller.
export const TASK_IMPORT_PER_MINUTE = 5;

// "Undo" of delete: restore requests per minute.
export const TASK_RESTORE_PER_MINUTE = 10;
