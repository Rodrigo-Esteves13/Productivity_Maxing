import { escapeCsvField } from '../utils/taskExportFormats';
import type { MedicationHistory } from '../types/models';

export interface MedHistoryCsvLabels {
  date: string;
  scheduled: string;
  taken: string;
}

// CSV of the daily adherence history: one line per day (planned and taken
// doses). It only counts, it does not evaluate. Fields escaped by the shared function.
export function medHistoryToCsv(history: MedicationHistory, labels: MedHistoryCsvLabels): string {
  const lines = [[labels.date, labels.scheduled, labels.taken].map(escapeCsvField).join(',')];
  for (const day of history.days) {
    lines.push([day.date, String(day.scheduled), String(day.taken)].map(escapeCsvField).join(','));
  }
  return lines.join('\n') + '\n';
}

// Percentage of a day for the bar label; null when there are no planned doses.
const PERCENT = 100;
export function dayPercent(taken: number, scheduled: number): number | null {
  return scheduled === 0 ? null : Math.min(PERCENT, Math.round((taken / scheduled) * PERCENT));
}
