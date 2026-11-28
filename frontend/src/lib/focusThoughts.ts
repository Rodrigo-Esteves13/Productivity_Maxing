// Thoughts saved during focus ("Got distracted"): a single personal
// note, one line per thought, the most recent at the end.
// Equal to PERSONAL_NOTE_BODY_MAX_LENGTH in the backend (personal-notes.constants.ts).
export const NOTE_BODY_MAX_LENGTH = 10_000;
export const THOUGHT_MAX_LENGTH = 200;

const LINE_PREFIX = '- ';

// Note title in each language (focus.distractions.noteTitle). Used to
// find the note again after you change language, instead of creating another.
export const FOCUS_NOTE_TITLES: readonly string[] = [
  'During focus',
  'Durante o foco',
  'Durante el enfoque',
  'Pendant la concentration',
  'Während des Fokus',
  '集中中のメモ',
  '집중하는 동안',
  '专注期间',
];

export interface AppendedThought {
  body: string;
  // Old lines discarded so the note fits within the limit.
  dropped: number;
}

// Appends a line "- <when> <thought>". If the note exceeds the limit,
// discards the oldest lines (never cuts one in half).
export function appendThought(body: string, thought: string, stamp: string): AppendedThought {
  // Array.from counts characters (not UTF-16 units): never splits a surrogate pair.
  const clean = Array.from(thought.trim().replace(/\s+/g, ' ')).slice(0, THOUGHT_MAX_LENGTH).join('');
  const lines = body.split('\n').filter((l) => l.trim() !== '');
  if (!clean) return { body, dropped: 0 };
  lines.push(`${LINE_PREFIX}${stamp} ${clean}`);
  let dropped = 0;
  while (lines.length > 1 && lines.join('\n').length > NOTE_BODY_MAX_LENGTH) {
    lines.shift();
    dropped += 1;
  }
  return { body: lines.join('\n'), dropped };
}
