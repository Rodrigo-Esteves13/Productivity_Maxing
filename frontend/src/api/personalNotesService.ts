import { onSessionReset } from '../lib/sessionReset';
import api from './client';
import type { PersonalNote } from '../types/models';
import { appendThought, FOCUS_NOTE_TITLES } from '../lib/focusThoughts';

export interface PersonalNoteInput {
  title?: string;
  body?: string;
  pinned?: boolean;
  // ISO with time; null clears the reminder.
  remindAt?: string | null;
  done?: boolean;
}

// A single note, from the list (there is no GET /notes/:id route).
const getPersonalNote = async (id: string): Promise<PersonalNote | undefined> =>
  (await getPersonalNotes()).find((n) => n.id === id);

export const getPersonalNotes = async (): Promise<PersonalNote[]> => (await api.get<PersonalNote[]>('/notes')).data;

export const createPersonalNote = async (input: PersonalNoteInput & { title: string }): Promise<PersonalNote> =>
  (await api.post<PersonalNote>('/notes', input)).data;

export const updatePersonalNote = async (id: string, input: PersonalNoteInput): Promise<PersonalNote> =>
  (await api.patch<PersonalNote>(`/notes/${encodeURIComponent(id)}`, input)).data;

export const deletePersonalNote = async (id: string): Promise<void> => {
  await api.delete(`/notes/${encodeURIComponent(id)}`);
};

// Note where focus thoughts land: the id stays in memory after the
// first time (does not list all notes again) and the saves run one
// at a time, even when coming from several instances of the button, so they
// are not lost and do not create two notes.
let focusNoteId: string | null = null;
let focusQueue: Promise<unknown> = Promise.resolve();
onSessionReset(() => {
  focusNoteId = null;
});

async function findFocusNote(): Promise<PersonalNote | undefined> {
  return (await getPersonalNotes()).find((n) => FOCUS_NOTE_TITLES.includes(n.title));
}

async function appendOnce(title: string, thought: string, stamp: string): Promise<number> {
  const existing = focusNoteId ? await getPersonalNote(focusNoteId) : await findFocusNote();
  if (existing) {
    focusNoteId = existing.id;
    const { body, dropped } = appendThought(existing.body, thought, stamp);
    await updatePersonalNote(existing.id, { body });
    return dropped;
  }
  const { body, dropped } = appendThought('', thought, stamp);
  focusNoteId = (await createPersonalNote({ title, body })).id;
  return dropped;
}

// Appends a thought to the focus note (creates it if it does not exist yet).
// Returns how many old lines were discarded to fit.
export const appendFocusThought = (title: string, thought: string, stamp: string): Promise<number> => {
  const run = focusQueue.then(async () => {
    try {
      return await appendOnce(title, thought, stamp);
    } catch (error) {
      // The stored id may no longer exist (note deleted): tries once from scratch.
      if (!focusNoteId) throw error;
      focusNoteId = null;
      return appendOnce(title, thought, stamp);
    }
  });
  focusQueue = run.catch(() => undefined);
  return run;
};
