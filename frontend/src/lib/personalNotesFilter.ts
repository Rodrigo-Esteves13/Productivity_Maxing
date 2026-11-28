import type { PersonalNote } from '../types/models';

// Mirrors the backend MAX_PERSONAL_NOTES_PER_USER (personal-notes.constants.ts).
export const PERSONAL_NOTES_MAX = 500;
// From this fraction of the limit the page shows the "N of MAX" counter.
export const PERSONAL_NOTES_NEAR_LIMIT_RATIO = 0.8;

export type NoteFilter = 'all' | 'reminder' | 'done' | 'pinned';

export const NOTE_FILTERS: readonly NoteFilter[] = ['all', 'reminder', 'done', 'pinned'];

const NOTE_PREDICATES: Record<NoteFilter, (note: PersonalNote) => boolean> = {
  all: () => true,
  // "With reminder": still pending and with a set time.
  reminder: (note) => note.remindAt !== null && note.doneAt === null,
  done: (note) => note.doneAt !== null,
  pinned: (note) => note.pinned,
};

/** Notes matching the status filter; the original order is kept. */
export function filterNotesByState(notes: readonly PersonalNote[], filter: NoteFilter): PersonalNote[] {
  return notes.filter(NOTE_PREDICATES[filter]);
}

/** true when a large fraction of the note limit has been used. */
export function isNearNoteLimit(
  count: number,
  max: number = PERSONAL_NOTES_MAX,
  ratio: number = PERSONAL_NOTES_NEAR_LIMIT_RATIO,
): boolean {
  return count >= Math.floor(max * ratio);
}

/** true when no new note fits any more. */
export function isNoteLimitReached(count: number, max: number = PERSONAL_NOTES_MAX): boolean {
  return count >= max;
}

export interface NotesExportLabels {
  done: string;
  pinned: string;
  // Single line text for the reminder ("Reminder: 12/05 09:00").
  reminder: (iso: string) => string;
}

/** Plain text with all notes, to download as .txt. */
export function notesToText(notes: readonly PersonalNote[], labels: NotesExportLabels): string {
  return notes
    .map((note) => {
      const flags = [note.pinned ? labels.pinned : '', note.doneAt ? labels.done : ''].filter(Boolean);
      const heading = flags.length > 0 ? `${note.title} [${flags.join(', ')}]` : note.title;
      const lines = [heading];
      if (note.remindAt) lines.push(labels.reminder(note.remindAt));
      if (note.body) lines.push('', note.body);
      return lines.join('\n');
    })
    .join('\n\n----------\n\n');
}

/** true when the value of a datetime-local ("YYYY-MM-DDTHH:mm") has already passed. */
export function isPastLocalInput(value: string, now: number = Date.now()): boolean {
  if (!value) return false;
  const at = new Date(value).getTime();
  return Number.isFinite(at) && at <= now;
}
