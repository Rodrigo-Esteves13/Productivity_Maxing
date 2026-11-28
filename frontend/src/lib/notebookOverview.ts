import type { NotebookEntry, NotebookEntrySummary, NotebookEntryType } from '../types/models';

const MS_PER_DAY = 86_400_000;
// Above this the "class number" no longer looks like a real sequence (e.g. 2026).
const MAX_CLASS_SEQUENCE = 60;

/**
 * First part of the text of an entry, without Markdown/table marks,
 * for the list and the summary. Empty when there is no text.
 */
export function entryPreview(text: string | null | undefined, max = 120): string {
  if (!text) return '';
  const plain = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^\s*(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
    .replace(/[*_`~|]+/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length > max ? `${plain.slice(0, max - 1).trimEnd()}…` : plain;
}

/**
 * Missing classes in the sequence 1..highest number used (e.g. you have #1, #2, #4 ->
 * #3 is missing). Only class entries with a number count.
 */
export function missingClassNumbers(entries: Pick<NotebookEntry, 'entryType' | 'classNumber'>[]): number[] {
  const used = new Set(
    entries
      .filter((e) => e.entryType === 'CLASS' && e.classNumber != null && e.classNumber > 0)
      .map((e) => e.classNumber as number),
  );
  if (used.size === 0) return [];
  const highest = Math.max(...used);
  if (highest > MAX_CLASS_SEQUENCE) return [];
  const missing: number[] = [];
  for (let n = 1; n < highest; n++) if (!used.has(n)) missing.push(n);
  return missing;
}

export function countByType(entries: Pick<NotebookEntry, 'entryType'>[]): Record<NotebookEntryType, number> {
  const counts: Record<NotebookEntryType, number> = { CLASS: 0, NOTE: 0, STUDY: 0 };
  for (const e of entries) counts[e.entryType] += 1;
  return counts;
}

/** "today", "yesterday", "5 days ago" in the app language (by calendar days). */
export function relativeDay(iso: string, locale: string, now = new Date()): string {
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOfDay(new Date(iso)) - startOfDay(now)) / MS_PER_DAY);
  return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(days, 'day');
}

// Same as the backend (listSummariesForArea): the summary carries the start of the text.
const SUMMARY_PREVIEW_CHARS = 400;

/** The list row from a full entry (after create/save). */
export function toEntrySummary(entry: NotebookEntry): NotebookEntrySummary {
  return {
    id: entry.id,
    areaId: entry.areaId,
    title: entry.title,
    entryType: entry.entryType,
    classNumber: entry.classNumber,
    date: entry.date,
    preview: entry.textContent ? entry.textContent.slice(0, SUMMARY_PREVIEW_CHARS) : null,
    photoCount: entry.photos?.length ?? 0,
    attachmentCount: entry.attachments?.length ?? 0,
  };
}
