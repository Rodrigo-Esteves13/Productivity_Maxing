// Last announcement of each class group the person already saw (per browser).
// Without push enabled they did not know there were new announcements: the class
// group list compares this with latestAnnouncementAt and shows "new announcement".
export const STORAGE_KEY = 'class-announcements-seen';
// Key used before the rename: moved to STORAGE_KEY on the first read.
export const LEGACY_STORAGE_KEY = 'turma-announcements-seen';

type SeenMap = Record<string, string>;

function migrateLegacyKey(): void {
  const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
  if (legacy === null) return;
  if (localStorage.getItem(STORAGE_KEY) === null) localStorage.setItem(STORAGE_KEY, legacy);
  localStorage.removeItem(LEGACY_STORAGE_KEY);
}

function load(): SeenMap {
  try {
    migrateLegacyKey();
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? (parsed as SeenMap) : {};
  } catch {
    return {};
  }
}

export function hasUnseenAnnouncement(classGroupId: string, latestAt: string | null): boolean {
  if (!latestAt) return false;
  const seen = load()[classGroupId];
  return !seen || new Date(latestAt).getTime() > new Date(seen).getTime();
}

export function markAnnouncementsSeen(classGroupId: string, at: string = new Date().toISOString()): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...load(), [classGroupId]: at }));
  } catch {
    // Best-effort only.
  }
}
