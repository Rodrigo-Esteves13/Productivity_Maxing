import type { ClassOccurrence, WorkShiftOccurrence } from '../types/models';

export type AgendaItem =
  | { kind: 'class'; id: string; startMinutes: number; endMinutes: number; occurrence: ClassOccurrence }
  | { kind: 'shift'; id: string; startMinutes: number; endMinutes: number; occurrence: WorkShiftOccurrence };

/**
 * Merges classes and shifts of ONE day into a single list in time order. Before,
 * the grid showed all classes first and then all shifts, so a shift at 08:00
 * appeared after a class at 14:00.
 */
export function mergeAgenda(classes: ClassOccurrence[], shifts: WorkShiftOccurrence[]): AgendaItem[] {
  const items: AgendaItem[] = [
    ...classes.map((occurrence): AgendaItem => ({
      kind: 'class',
      id: occurrence.id,
      startMinutes: occurrence.startMinutes,
      endMinutes: occurrence.endMinutes,
      occurrence,
    })),
    ...shifts.map((occurrence): AgendaItem => ({
      kind: 'shift',
      id: `${occurrence.shiftId}-${occurrence.date}`,
      startMinutes: occurrence.startMinutes,
      endMinutes: occurrence.endMinutes,
      occurrence,
    })),
  ];
  return items.sort((a, b) => a.startMinutes - b.startMinutes || a.endMinutes - b.endMinutes);
}
