// How long a deleted task or notebook entry can still be restored. Older rows
// are removed for good (with their files) by the reminders cron.
export const SOFT_DELETE_RETENTION_MS = 24 * 60 * 60 * 1000;

// Rows removed per model in one purge pass.
export const SOFT_DELETE_PURGE_BATCH = 200;

export function restoreCutoff(now: Date = new Date()): Date {
  return new Date(now.getTime() - SOFT_DELETE_RETENTION_MS);
}
