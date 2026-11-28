// Local copy of what failed to save when leaving a notebook entry
// (network down, 5xx, conflict). Kept in sessionStorage (this tab
// only, erased on close) and the entry offers to restore it when reopened.
const KEY_PREFIX = 'pmaxing:notebook-unsaved:';

function keyFor(entryId: string): string {
  return `${KEY_PREFIX}${entryId}`;
}

export function saveUnsavedEntryDraft<T>(entryId: string, payload: T): boolean {
  try {
    sessionStorage.setItem(keyFor(entryId), JSON.stringify(payload));
    return true;
  } catch {
    // Without storage (private mode, quota): only the warning remains.
    return false;
  }
}

export function readUnsavedEntryDraft<T>(entryId: string): T | null {
  try {
    const raw = sessionStorage.getItem(keyFor(entryId));
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function clearUnsavedEntryDraft(entryId: string): void {
  try {
    sessionStorage.removeItem(keyFor(entryId));
  } catch {
    // nada a limpar
  }
}
