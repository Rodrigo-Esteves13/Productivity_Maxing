import { useAcademic } from '../context/useAcademic';
import { toDateKey, todayKey } from '../lib/dateKey';
import { addUtcDays, todayUtcAnchored } from '../lib/weekDates';

// No active period ("all periods" view): last ~6 months.
const FALLBACK_DAYS = 183;

// "YYYY-MM-DD" range of the active period, used by the Schedule cards
// that summarize the semester (attendance, study vs classes).
export function useActivePeriodRange(): { from: string; to: string } {
  const { activePeriod } = useAcademic();
  const from = activePeriod
    ? activePeriod.startDate.slice(0, 10)
    : toDateKey(addUtcDays(todayUtcAnchored(), -FALLBACK_DAYS));
  const to = activePeriod?.endDate?.slice(0, 10) ?? todayKey();
  return { from, to };
}
