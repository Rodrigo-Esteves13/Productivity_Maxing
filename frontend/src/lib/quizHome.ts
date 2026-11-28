// Pure calculations of a quiz start screen.
import { generatedShare, makeGenerated } from './quizPlay';
import { GENERATOR_KINDS, type GeneratorKind } from './quizGenerators';
import type { Quiz, QuizQuestion } from './quizFormat';
import { shuffle, wasAnswered, type QuizSession } from './quizSession';
import { foldText } from './textSearch';

export const toggleItem = <T>(list: T[], value: T): T[] =>
  list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

// Turns a generator on or off, keeping the catalog order.
export function toggleGeneratorKind(enabled: GeneratorKind[], kind: GeneratorKind): GeneratorKind[] {
  return GENERATOR_KINDS.filter((k) => (k === kind ? !enabled.includes(k) : enabled.includes(k)));
}

// Answers already given in the attempt in progress.
export function countAnswered(questions: QuizQuestion[], session: QuizSession | null): number {
  if (!session) return 0;
  const byId = new Map(questions.map((q) => [q.id, q]));
  return session.items.filter((it) => {
    const q = byId.get(it.id);
    return q ? wasAnswered(q, it, session.mode) : false;
  }).length;
}

// Question bank: chosen topics and text in the statement or in the options.
export function filterBank(questions: Quiz['questions'], topics: string[], search: string): QuizQuestion[] {
  const needle = foldText(search.trim());
  return questions.filter(
    (q) => (topics.length === 0 || topics.includes(q.topic)) && (!needle || foldText(`${q.prompt} ${q.options.join(' ')}`).includes(needle)),
  );
}

// Adds ~25% generated questions to a selection from the bank. Without
// generators (empty list) the selection stays as it is.
export function mixWithGenerated(
  size: number,
  pick: (n: number) => QuizQuestion[],
  generators: GeneratorKind[],
  t: Parameters<typeof makeGenerated>[2],
): QuizQuestion[] {
  if (generators.length === 0) return pick(size);
  const generated = generatedShare(size);
  return shuffle([...pick(size - generated), ...makeGenerated(generators, generated, t)]);
}
