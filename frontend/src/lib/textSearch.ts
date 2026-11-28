// Local search insensitive to case and accents ("revisao"
// finds "Revisão"). Used in the Ctrl+K palette for tasks, which are already
// in memory with notes and subtasks.

const MARKS = /\p{M}/gu;

export function foldText(text: string): string {
  return text.normalize('NFD').replace(MARKS, '').toLowerCase();
}

export interface TextSnippet {
  before: string;
  match: string;
  after: string;
}

// Position in the original text of each character of the folded text. "Revisão"
// written with a separate accent (text pasted from macOS: "a" + "~") loses
// a character when folded, so positions do not match without this.
function foldWithMap(text: string): { folded: string; map: number[] } {
  let folded = '';
  const map: number[] = [];
  let index = 0;
  for (const char of text) {
    const piece = foldText(char);
    for (let k = 0; k < piece.length; k++) {
      folded += piece[k];
      map.push(index);
    }
    index += char.length;
  }
  map.push(index);
  return { folded, map };
}

/**
 * The text excerpt around the first occurrence of `foldedQuery` (already
 * passed through foldText), with `context` characters before. null if there is none.
 * Line breaks become spaces, so it fits on one line.
 */
export function snippetAround(text: string, foldedQuery: string, context = 30): TextSnippet | null {
  if (!foldedQuery) return null;
  const { folded, map } = foldWithMap(text);
  const at = folded.indexOf(foldedQuery);
  if (at === -1) return null;
  const start = map[at];
  const end = map[at + foldedQuery.length];
  const from = Math.max(0, start - context);
  const flat = (part: string) => part.replace(/\s+/g, ' ');
  return {
    before: (from > 0 ? '...' : '') + flat(text.slice(from, start)).trimStart(),
    match: flat(text.slice(start, end)),
    // The rest is cut by CSS; 120 is enough to fill the line.
    after: flat(text.slice(end, end + 120)),
  };
}
