import { toDateKey } from './dateKey';
import { MS_PER_DAY } from './timeConstants';

// Date windows to request the one-off intakes. The backend accepts at most 62
// days per request (MAX_INTAKE_RANGE_DAYS), so a longer period goes in
// several requests.
export const INTAKE_WINDOW_DAYS = 61;
export const MAX_INTAKE_HISTORY_DAYS = 365;

export interface DateWindow {
  from: string;
  to: string;
}

/** The last `days` days (includes `today`), from the most recent window to the oldest. */
export function intakeWindows(today: string, days: number): DateWindow[] {
  const end = Date.parse(today);
  const keyBefore = (offset: number) => toDateKey(new Date(end - offset * MS_PER_DAY));
  const windows: DateWindow[] = [];
  for (let start = 0; start < days; start += INTAKE_WINDOW_DAYS) {
    const last = Math.min(days, start + INTAKE_WINDOW_DAYS) - 1;
    windows.push({ from: keyBefore(last), to: keyBefore(start) });
  }
  return windows;
}
