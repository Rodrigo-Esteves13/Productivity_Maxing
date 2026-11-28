// "Leech" cards: failed too many times. Pure, no network; the backend already
// stores `lapses`.
import type { Flashcard } from '../types/models';

export const LEECH_LAPSES = 8;
// Backs longer than this ask to be split into several cards.
export const LEECH_LONG_BACK = 200;
// Fronts longer than this usually work better as a cloze.
export const LEECH_LONG_FRONT = 80;

export type LeechAdvice = 'rewrite' | 'split' | 'cloze';

export const isLeech = (card: Pick<Flashcard, 'lapses'>): boolean => card.lapses >= LEECH_LAPSES;

export const leechAdviceKey = (card: Pick<Flashcard, 'front' | 'back'>): LeechAdvice => {
  if (card.back.length > LEECH_LONG_BACK || card.back.includes('\n')) return 'split';
  if (card.front.length > LEECH_LONG_FRONT) return 'cloze';
  return 'rewrite';
};
