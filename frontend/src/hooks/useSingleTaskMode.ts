import { STORAGE_KEYS } from '../lib/storageKeys';
import { OFF_BY_DEFAULT, usePersistedState } from './usePersistedState';

const STORAGE_KEY = STORAGE_KEYS.singleTaskMode;

// "Single task" mode of the Dashboard (see lib/mostUrgentTask.ts). Local
// browser preference, off by default.
export function useSingleTaskMode() {
  const [isSingleTaskMode, setIsSingleTaskMode] = usePersistedState(STORAGE_KEY, OFF_BY_DEFAULT);

  return { isSingleTaskMode, setIsSingleTaskMode };
}
