// Format of quizzes generated outside the app (prompt copied to any AI)
// and loaded as JSON. Everything runs in the browser: the file is checked,
// cleaned and stored only on this device until you discard it.
import type { QuizDiagram } from './quizDiagram';

export const QUIZ_FORMAT_ID = 'pmaxing-quiz';
export const QUIZ_FORMAT_VERSION = 1;

export const QUIZ_KINDS = ['single', 'multi', 'truefalse', 'typed', 'order', 'match'] as const;
export type QuizKind = (typeof QUIZ_KINDS)[number];

// Check limits (file, structure and texts).
export const QUIZ_MAX_FILE_BYTES = 1024 * 1024;
export const QUIZ_MAX_QUESTIONS = 500;
export const QUIZ_MAX_TOPICS = 50;
export const QUIZ_MAX_DEPTH = 8;
export const QUIZ_TITLE_MAX = 120;
export const QUIZ_TOPIC_MAX = 80;
export const QUIZ_LANGUAGE_MAX = 16;
export const QUIZ_PROMPT_MIN = 5;
export const QUIZ_PROMPT_MAX = 2000;
export const QUIZ_CODE_MAX = 4000;
export const QUIZ_OPTION_MAX = 500;
export const QUIZ_EXPLANATION_MAX = 3000;
export const QUIZ_MIN_OPTIONS = 3;
export const QUIZ_MAX_OPTIONS = 8;
export const QUIZ_MIN_ITEMS = 3;
export const QUIZ_MAX_ITEMS = 10;
export const QUIZ_MAX_ACCEPTED = 10;
export const QUIZ_MAX_SOURCES = 5;
export const QUIZ_SOURCE_TITLE_MAX = 200;
export const QUIZ_URL_MAX = 2000;
export const TRUE_FALSE_OPTIONS = 2;
// Diagrams per quiz and maximum size of the id of each.
export const QUIZ_MAX_FIGURES = 40;
export const QUIZ_FIGURE_ID_MAX = 40;

// Timed exam as in the example quiz: 72 s per question.
export const QUIZ_DEFAULT_SECONDS_PER_QUESTION = 72;
export const QUIZ_MIN_SECONDS_PER_QUESTION = 15;
export const QUIZ_MAX_SECONDS_PER_QUESTION = 600;

export interface QuizSource {
  title: string;
  url: string | null;
}

export interface QuizQuestion {
  id: string;
  topic: string;
  kind: QuizKind;
  prompt: string;
  code: string | null;
  // Id of a diagram in Quiz.figures (shown with the question).
  figure: string | null;
  // single, multi, truefalse: opcoes e indices certos.
  options: string[];
  answer: number[];
  // typed: respostas aceites.
  accepted: string[];
  // order: items in the correct order.
  items: string[];
  // match: each left item links to an index on the right.
  left: string[];
  right: string[];
  pairs: number[];
  explanation: string;
  sources: QuizSource[];
}

export interface Quiz {
  title: string;
  language: string;
  secondsPerQuestion: number;
  topics: string[];
  questions: QuizQuestion[];
  // Canonical diagrams (data only, see quizDiagram.ts), shared between questions.
  figures: Record<string, QuizDiagram>;
}

// Student answer, per type.
export interface QuizResponse {
  selected: number[];
  text: string;
  // order: indices (of the original items) in the chosen order.
  order: number[];
  // match: for each left item, chosen index on the right (-1 empty).
  match: number[];
}

export const EMPTY_RESPONSE: QuizResponse = { selected: [], text: '', order: [], match: [] };
