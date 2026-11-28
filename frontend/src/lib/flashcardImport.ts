// Card import from pasted text (Quizlet, Anki, spreadsheets):
// one card per line, front and back separated by TAB, semicolon or
// comma (the first that appears in the line; the back may have more
// commas). Pure, no network.
import { unneutralizeFormulaPrefix } from '../utils/csvParse';

export const IMPORT_FRONT_MAX = 300;
export const IMPORT_BACK_MAX = 2000;
// Mirrors the backend FLASHCARD_BULK_MAX (flashcards.constants.ts).
export const IMPORT_BATCH_MAX = 100;
const SEPARATORS = ['\t', ';', ','] as const;

export type ImportSkipReason = 'noSeparator' | 'empty' | 'tooLong' | 'duplicate';

export interface ImportedCard {
  front: string;
  back: string;
}

export interface ImportSkip {
  line: number;
  reason: ImportSkipReason;
}

export interface ImportParseResult {
  cards: ImportedCard[];
  skipped: ImportSkip[];
}

function splitLine(line: string): [string, string] | null {
  let best = -1;
  for (const separator of SEPARATORS) {
    const at = line.indexOf(separator);
    if (at !== -1 && (best === -1 || at < best)) best = at;
  }
  // Tab wins whenever present (it is the Quizlet and Anki format).
  const tab = line.indexOf('\t');
  if (tab !== -1) best = tab;
  if (best === -1) return null;
  const field = (text: string) => unneutralizeFormulaPrefix(text.trim());
  return [field(line.slice(0, best)), field(line.slice(best + 1))];
}

/** `existingFronts`: fronts the user already has (case-insensitive comparison). */
export function parseFlashcardText(text: string, existingFronts: readonly string[] = []): ImportParseResult {
  const seen = new Set(existingFronts.map((front) => front.trim().toLowerCase()));
  const cards: ImportedCard[] = [];
  const skipped: ImportSkip[] = [];
  text.split(/\r?\n/).forEach((raw, index) => {
    if (!raw.trim()) return;
    const line = index + 1;
    const parts = splitLine(raw);
    if (!parts) return void skipped.push({ line, reason: 'noSeparator' });
    const [front, back] = parts;
    if (!front || !back) return void skipped.push({ line, reason: 'empty' });
    if (front.length > IMPORT_FRONT_MAX || back.length > IMPORT_BACK_MAX) {
      return void skipped.push({ line, reason: 'tooLong' });
    }
    const key = front.toLowerCase();
    if (seen.has(key)) return void skipped.push({ line, reason: 'duplicate' });
    seen.add(key);
    cards.push({ front, back });
  });
  return { cards, skipped };
}

export function chunkCards<T>(cards: readonly T[], size: number = IMPORT_BATCH_MAX): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < cards.length; i += size) chunks.push(cards.slice(i, i + size));
  return chunks;
}

// Mirrors the backend MAX_FLASHCARDS_PER_USER.
export const FLASHCARD_USER_MAX = 2000;

export interface ReverseResult {
  // Final cards: originals followed by the accepted reversed ones.
  cards: ImportedCard[];
  reverseCount: number;
  // Reversed ones not created: back larger than the front accepts / repeated front /
  // per user card limit.
  skippedTooLong: number;
  skippedDuplicate: number;
  skippedOverCap: number;
}

/**
 * Adds the reversed card (back becomes front) to each card. `existingFronts`
 * are the fronts the user already has; `existingCount` counts toward the global limit.
 * A reversed one is skipped if the back does not fit in a front, if the front
 * already exists (or belongs to another card in the batch) or if it would exceed
 * the card limit.
 */
export function withReverseCards(
  cards: readonly ImportedCard[],
  existingFronts: readonly string[] = [],
  existingCount: number = existingFronts.length,
): ReverseResult {
  const seen = new Set(existingFronts.map((front) => front.trim().toLowerCase()));
  for (const card of cards) seen.add(card.front.trim().toLowerCase());
  const result: ReverseResult = {
    cards: [...cards],
    reverseCount: 0,
    skippedTooLong: 0,
    skippedDuplicate: 0,
    skippedOverCap: 0,
  };
  for (const card of cards) {
    if (card.back.length > IMPORT_FRONT_MAX) {
      result.skippedTooLong += 1;
      continue;
    }
    const key = card.back.trim().toLowerCase();
    if (seen.has(key)) {
      result.skippedDuplicate += 1;
      continue;
    }
    if (existingCount + result.cards.length >= FLASHCARD_USER_MAX) {
      result.skippedOverCap += 1;
      continue;
    }
    seen.add(key);
    result.cards.push({ front: card.back, back: card.front });
    result.reverseCount += 1;
  }
  return result;
}
