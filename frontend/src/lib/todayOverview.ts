import type { AgendaItem } from './agenda';
import type { StudyPlanSuggestion } from '../types/models';
import { MINUTES_PER_HOUR } from './timeConstants';

// Choices of the Dashboard "Today" card, separated from the component so they
// can be tested without a clock or requests.

/** Minutes since midnight on the viewer's clock. */
export function minutesSinceMidnight(date: Date): number {
  return date.getHours() * MINUTES_PER_HOUR + date.getMinutes();
}

/** Class or shift happening now, otherwise the next one today. null = none left. */
export function currentOrNextAgendaItem(items: AgendaItem[], nowMinutes: number): AgendaItem | null {
  return items.find((item) => item.endMinutes > nowMinutes) ?? null;
}

/** Study block of today that is in progress or the next one (study plan suggestions). */
export function nextStudyBlock(
  suggestions: StudyPlanSuggestion[],
  todayKey: string,
  nowMinutes: number,
): StudyPlanSuggestion | null {
  return (
    suggestions
      .filter((block) => block.date.slice(0, 10) === todayKey && block.endMinutes > nowMinutes)
      .sort((a, b) => a.startMinutes - b.startMinutes)[0] ?? null
  );
}
