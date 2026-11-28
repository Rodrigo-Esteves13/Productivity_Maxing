import type { EntryShareBadge } from '../components/Notebook/NotebookEntryList';
import type { Area, NotebookEntrySummary } from '../types/models';

// The title can never be empty (the backend requires @IsNotEmpty). Without a
// detected class, uses the date written out instead of leaving it blank.
export function buildFallbackTitle(locale: string, date: Date = new Date()): string {
  const label = date.toLocaleDateString(locale, {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
  });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

// Highest classNumber already used in this Area (among CLASS entries) + 1, only
// a suggestion, it never stops the user from repeating or skipping a
// number (see the original request: one physical class may cover two
// courses and he wants two separate entries, each as if it were
// "turning the page").
export function nextClassNumber(entries: Pick<NotebookEntrySummary, 'entryType' | 'classNumber'>[]): number {
  const usedNumbers = entries
    .filter((e) => e.entryType === 'CLASS' && e.classNumber != null)
    .map((e) => e.classNumber as number);
  return usedNumbers.length > 0 ? Math.max(...usedNumbers) + 1 : 1;
}

// The course to open when none is chosen: those of the period first.
export function fallbackArea(areas: Area[]): Area | null {
  return areas.find((a) => a.usedInPeriod) ?? areas[0] ?? null;
}

// Previous/next in list order (most recent first): "previous" is the older
// entry that follows, "next" the more recent one.
export function adjacentEntries<T extends { id: string }>(
  entries: T[],
  selectedId: string | null,
): { selectedIndex: number; olderEntry: T | null; newerEntry: T | null } {
  const selectedIndex = selectedId ? entries.findIndex((e) => e.id === selectedId) : -1;
  return {
    selectedIndex,
    olderEntry: selectedIndex >= 0 ? (entries[selectedIndex + 1] ?? null) : null,
    newerEntry: selectedIndex > 0 ? entries[selectedIndex - 1] : null,
  };
}

// Sharing state of each note (icon and pending items in the list).
export function shareBadges(
  items: { entryId: string; pendingRequests: number; pendingProposals: number }[],
): Map<string, EntryShareBadge> {
  return new Map(
    items.map((share) => [share.entryId, { waiting: share.pendingRequests + share.pendingProposals }]),
  );
}
