// Security check and normalization of a quiz in JSON (coming from a
// file or pasted). Never evaluates code: only JSON.parse, then an
// allowlist of fields, size limits and clean text (no HTML; only
// the minimal markdown that QuizRichText renders as text). Figures only as
// data (see quizDiagram.ts): the app draws them, never SVG or HTML from the JSON.
//
// The output (canonical quiz) is a fixed point: checking it again gives the same
// quiz and every check as 'pass'. The server only accepts that (recheckCanonicalQuiz).
//
// Implemented in quizImport{Types,Shared,Json,Meta,Question,Check}.ts; the
// backend has a copy in quizzes/quiz-check.ts.
export type {
  QuizCheckId,
  QuizCheckStatus,
  QuizCheck,
  QuizSkipReason,
  QuizSkip,
  QuizImportReport,
} from './quizImportTypes';
export { sanitizeQuizText } from './quizImportShared';
export { parseQuizJson } from './quizImportJson';
export { checkQuizText, canonicalQuizText, recheckCanonicalQuiz } from './quizImportCheck';
