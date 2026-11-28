// The Command Palette passed the chosen entry to Notebook through
// sessionStorage, read only on mount: when already on /notebook nothing happened and
// the snapshot stayed to be opened later, stale. Now it navigates to
// ?entry=<id> (notebookEntryPath). This only cleans up what a tab with the
// old version may have left.
const KEY = 'pmaxing:pending-notebook-entry';

export function clearPendingNotebookEntry(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // no sessionStorage: nothing to clean
  }
}
