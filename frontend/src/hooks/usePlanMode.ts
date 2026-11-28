import { useContext } from 'react';
import { PlanModeContext } from '../context/plan-mode-context';
import type { GradeScenario } from '../api/academicService';
import { OFF_BY_DEFAULT, usePersistedState } from './usePersistedState';

const STORAGE_KEY = 'pm-plan-mode';

// Local preference of plan mode (same format as useExamMode): off by default,
// remembered on this device.
export function usePlanModePref() {
  const [isPlanMode, setIsPlanMode] = usePersistedState(STORAGE_KEY, OFF_BY_DEFAULT);
  return { isPlanMode, setIsPlanMode };
}

/** Reads the Dashboard plan mode (false outside it). */
export function usePlanMode() {
  const value = useContext(PlanModeContext);
  const scenario: GradeScenario = value.isPlanMode ? 'plan' : 'real';
  return { ...value, scenario };
}
