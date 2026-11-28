import type { AcademicPeriod } from '../types/models';

// Periods for a <select>: most recent first (start date), archived ones
// at the end. The sort is stable, so ties keep the original order.
export function sortPeriodsForSelect<T extends Pick<AcademicPeriod, 'startDate' | 'isArchived'>>(periods: T[]): T[] {
  return [...periods].sort((a, b) => {
    if (a.isArchived !== b.isArchived) return a.isArchived ? 1 : -1;
    return new Date(b.startDate).getTime() - new Date(a.startDate).getTime();
  });
}

// Name with the archived tag (e.g. "2025/26 (archived)"); `archivedTag` already translated.
export function periodOptionLabel(period: Pick<AcademicPeriod, 'name' | 'isArchived'>, archivedTag: string): string {
  return period.isArchived ? `${period.name} ${archivedTag}` : period.name;
}
