import type { Flashcard } from '../types/models';
import { neutralizeFormulaPrefix } from '../utils/taskExportFormats';

// Sorting and export of the card list. Pure, no network.

export const CARD_SORTS = ['due', 'newest', 'front', 'lapses'] as const;
export type CardSort = (typeof CARD_SORTS)[number];

export const DEFAULT_CARD_SORT: CardSort = 'due';

const COMPARATORS: Record<CardSort, (a: Flashcard, b: Flashcard) => number> = {
  due: (a, b) => a.dueAt.localeCompare(b.dueAt),
  newest: (a, b) => b.createdAt.localeCompare(a.createdAt),
  front: (a, b) => a.front.localeCompare(b.front, undefined, { sensitivity: 'base', numeric: true }),
  lapses: (a, b) => b.lapses - a.lapses || a.dueAt.localeCompare(b.dueAt),
};

/** Card comparator for the requested sort order. */
export function cardComparator(sort: CardSort): (a: Flashcard, b: Flashcard) => number {
  return COMPARATORS[sort];
}

/** Sorted copy; never changes the original list. */
export function sortCards(cards: readonly Flashcard[], sort: CardSort): Flashcard[] {
  return [...cards].sort(COMPARATORS[sort]);
}

// One line per card, front and back separated by TAB: it must stay on a single
// line with no TAB inside the fields so the import can read it back.
const flattenField = (text: string) => text.replace(/\s*[\r\n]+\s*/g, ' ').replace(/\t/g, ' ').trim();

// A field starting with = + - @ would be a formula when opening the file in a
// spreadsheet (cards may come from other people's quizzes). Same
// apostrophe as CSV; the import strips it.
const exportField = (text: string) => neutralizeFormulaPrefix(flattenField(text));

/** Inverse of the import (lib/flashcardImport): "front<TAB>back" per line. */
export function cardsToTsv(cards: readonly Pick<Flashcard, 'front' | 'back'>[]): string {
  return cards.map((card) => `${exportField(card.front)}\t${exportField(card.back)}`).join('\n');
}
