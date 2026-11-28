import { usePersistedState, type PersistedCodec } from './usePersistedState';
import { clampHoursPerCredit, DEFAULT_HOURS_PER_CREDIT, parseStoredHoursPerCredit } from '../lib/ectsWorkload';

const STORAGE_KEY = 'ects-hours-per-credit';

const CODEC: PersistedCodec<number> = {
  parse: parseStoredHoursPerCredit,
};

// Work hours per credit of the "ECTS workload" card. Same pattern as
// useAbsenceLimitPref: best-effort localStorage, with default and reset.
export function useEctsHoursPref() {
  const [hoursPerCredit, setHoursPerCredit] = usePersistedState(STORAGE_KEY, CODEC);

  const setHours = (value: number) => setHoursPerCredit(clampHoursPerCredit(value));
  const resetHours = () => setHoursPerCredit(DEFAULT_HOURS_PER_CREDIT);

  return { hoursPerCredit, setHours, resetHours, isDefault: hoursPerCredit === DEFAULT_HOURS_PER_CREDIT };
}
