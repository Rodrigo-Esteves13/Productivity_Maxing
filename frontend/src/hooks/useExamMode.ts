import { STORAGE_KEYS } from '../lib/storageKeys';
import { OFF_BY_DEFAULT, usePersistedState } from './usePersistedState';

const STORAGE_KEY = STORAGE_KEYS.examMode;

// Dashboard exam mode (see lib/examMode.ts). Same format as
// useShowArchivedTasks: local preference, off by default.
export function useExamMode() {
  const [isExamMode, setIsExamMode] = usePersistedState(STORAGE_KEY, OFF_BY_DEFAULT);

  return { isExamMode, setIsExamMode };
}
