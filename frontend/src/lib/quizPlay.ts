// "Playable" quiz: the saved quiz plus the app-generated questions
// (quizGenerators) used by an attempt. Generated ones never come from the file:
// they are rebuilt from the id (type + seed), so the saved session only
// needs the ids.
import type { Quiz, QuizQuestion } from './quizFormat';
import type { QuizDiagram } from './quizDiagram';
import { shuffle } from './quizSession';
import { generateQuestion, isGeneratorKind, newSeed, parseGeneratedId, type GeneratorKind, type Translate } from './quizGenerators';

// Share of generated questions when mixed into an exam or practice (as in the example).
export const GENERATED_MIX_SHARE = 0.25;
export const CALC_SIZES = [10, 20, 30] as const;

// Types enabled in this quiz, without duplicates or unknown values.
export const enabledKinds = (raw: readonly unknown[] | undefined): GeneratorKind[] => [...new Set((raw ?? []).filter(isGeneratorKind))];

// Adds to the quiz the generated questions that appear in `ids` (of enabled types).
export function withGenerated(quiz: Quiz, ids: readonly string[], kinds: readonly GeneratorKind[], t: Translate): Quiz {
  const allowed = new Set(kinds);
  const questions: QuizQuestion[] = [];
  const figures: Record<string, QuizDiagram> = {};
  const seen = new Set<string>();
  ids.forEach((id) => {
    const parsed = parseGeneratedId(id);
    if (!parsed || !allowed.has(parsed.kind) || seen.has(id)) return;
    seen.add(id);
    const { question, figure } = generateQuestion(parsed.kind, parsed.seed, t);
    questions.push(question);
    if (figure && question.figure) figures[question.figure] = figure;
  });
  if (questions.length === 0) return quiz;
  return { ...quiz, questions: [...quiz.questions, ...questions], figures: { ...quiz.figures, ...figures } };
}

// N generated questions, rotating through the requested types (each with a new seed).
export function makeGenerated(kinds: readonly GeneratorKind[], count: number, t: Translate, rand: () => number = Math.random): QuizQuestion[] {
  if (kinds.length === 0) return [];
  const order = shuffle(kinds, rand);
  return Array.from({ length: count }, (_, i) => generateQuestion(order[i % order.length], newSeed(rand), t).question);
}

// How many generated questions go into an attempt of `size` questions.
export const generatedShare = (size: number): number => Math.round(size * GENERATED_MIX_SHARE);
