// localStorage key of the overdue check-in: stores the day on which this
// user's queue was answered (or was postponed with "Ask me
// later"). Per user: another account in the same browser on the same day has
// its own queue.
export const OVERDUE_CHECK_KEY_PREFIX = 'pmaxing:lastOverdueCheckDate';
// Old key (global, saved before answering). Only for cleanup.
export const LEGACY_OVERDUE_CHECK_KEY = OVERDUE_CHECK_KEY_PREFIX;

export function overdueCheckKey(userId: string): string {
  return `${OVERDUE_CHECK_KEY_PREFIX}:${userId}`;
}

// localStorage can throw (private mode, blocked storage): best-effort.
export function readOverdueCheckDay(userId: string): string | null {
  try {
    return localStorage.getItem(overdueCheckKey(userId));
  } catch {
    return null;
  }
}

export function writeOverdueCheckDay(userId: string, dayKey: string): void {
  try {
    localStorage.setItem(overdueCheckKey(userId), dayKey);
    localStorage.removeItem(LEGACY_OVERDUE_CHECK_KEY);
  } catch {
    // No storage: asks again on the next page, the backend filters.
  }
}
