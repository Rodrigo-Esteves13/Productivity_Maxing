import { ON_BY_DEFAULT, usePersistedState } from './usePersistedState';

const STORAGE_KEY = 'pm-notebook-autosave';
// Local preference (per device) of the Notebook auto save. On by default:
// nobody who never touched the toggle loses auto save. All open entries (and
// other tabs) see the same choice at the same time.
export function useNotebookAutosavePref() {
  const [autosaveEnabled, setAutosaveEnabled] = usePersistedState(STORAGE_KEY, ON_BY_DEFAULT);
  return { autosaveEnabled, setAutosaveEnabled };
}
