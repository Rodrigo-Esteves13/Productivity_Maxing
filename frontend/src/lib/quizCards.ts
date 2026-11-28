// Correct answer as text and sending wrong questions to the flashcards.

import type { QuizKind, QuizQuestion } from './quizFormat';
import { stripQuizMarkdown } from './quizMarkdown';
import { IMPORT_BACK_MAX, IMPORT_FRONT_MAX } from './flashcardImport';
import type { SessionItem } from './quizSessionTypes';
import { range } from './quizGrading';

// Wrong questions already sent to the flashcards (per quiz, on this device),
// so the same card is not offered twice.
export const QUIZ_CARDS_SENT_MAX_IDS = 500;
export const QUIZ_CARDS_SENT_MAX_QUIZZES = 50;

export const mergeSentIds = (prev: readonly string[], added: readonly string[], max: number = QUIZ_CARDS_SENT_MAX_IDS): string[] =>
  [...new Set([...prev, ...added])].slice(-max);

// Text of the correct answer (for the review and for the flashcards).
export function correctAnswerText(q: QuizQuestion): string {
  const ANSWER_TEXT: Record<QuizKind, () => string> = {
    single: () => q.answer.map((i) => q.options[i]).join('\n'),
    multi: () => q.answer.map((i) => q.options[i]).join('\n'),
    truefalse: () => q.answer.map((i) => q.options[i]).join('\n'),
    typed: () => q.accepted[0] ?? '',
    order: () => q.items.map((item, i) => `${i + 1}. ${item}`).join('\n'),
    match: () => q.left.map((l, i) => `${l}: ${q.right[q.pairs[i]]}`).join('\n'),
  };
  return ANSWER_TEXT[q.kind]();
}

// Item already with the correct answer (question bank: show the key).
export function answerKeyItem(q: QuizQuestion): SessionItem {
  return {
    id: q.id,
    perm: range(q.kind === 'match' ? q.right.length : q.options.length),
    response: { selected: q.answer, text: q.accepted[0] ?? '', order: range(q.items.length), match: q.pairs },
    flagged: false,
    checked: true,
    timeMs: 0,
  };
}

const ELLIPSIS = '...';
const clip = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - ELLIPSIS.length).replace(/\s+\S*$/, '')}${ELLIPSIS}`);

// A wrong question becomes a card: front = statement, back = correct answer
// and explanation (without markdown marks, cut at the card limits).
export function quizQuestionsToCards(questions: QuizQuestion[]): { front: string; back: string }[] {
  return questions.map((q) => ({
    front: clip(stripQuizMarkdown([q.prompt, q.code].filter(Boolean).join('\n')), IMPORT_FRONT_MAX),
    back: clip(stripQuizMarkdown([correctAnswerText(q), q.explanation].filter(Boolean).join('\n\n')), IMPORT_BACK_MAX),
  }));
}
