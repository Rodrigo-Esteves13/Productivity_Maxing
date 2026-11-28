import { QUIZ_MAX_FILE_BYTES } from './quiz-format';
import { MS_PER_DAY } from '../common/time.constants';

export const MAX_QUIZZES_PER_USER = 50;
export const QUIZ_WRITES_PER_MINUTE = 30;
export const QUIZ_IMPORTS_PER_MINUTE = 10;
// Sharing: open a link (preview) and create the copy in your own profile.
export const QUIZ_SHARE_PREVIEWS_PER_MINUTE = 30;
export const QUIZ_SHARE_ADDS_PER_MINUTE = 10;
export const QUIZ_SHARE_LISTS_PER_MINUTE = 30;
// Rows returned in the share and recipient lists.
export const QUIZ_SHARE_LIST_MAX = 100;
// Attempts kept per quiz (the oldest are dropped).
export const QUIZ_ATTEMPTS_KEPT = 100;
// Answer log per attempt inside Quiz.stats (quiz-attempt-log.ts).
// The limit is on the total of answers per quiz (about 150 KB in the worst case).
export const QUIZ_ATTEMPT_LOG_KEY = '@attempts';
export const QUIZ_LOG_MAX_ANSWERS = 2000;
export const QUIZ_ATTEMPT_MAX_DURATION_MS = MS_PER_DAY;
// Maximum time counted for a single answer (the rest is a forgotten pause).
export const QUIZ_QUESTION_MAX_TIME_MS = 30 * 60 * 1000;
// Question id: letters, digits, _ and -, up to 48 characters.
export const QUIZ_QUESTION_ID = /^[\w-]{1,48}$/;
// POST /quizzes/import: the body is { quizJson: canonical text }, with the text up to
// QUIZ_MAX_FILE_BYTES. Inside a JSON string each byte of the text takes at
// most 2 (\" and \\ are the worst cases; the canonical text has no raw control
// characters), plus the keys and quotes of the object. So a quiz that passes the
// client size check always fits within the body limit.
export const QUIZ_IMPORT_PATH = '/quizzes/import';
export const QUIZ_JSON_ESCAPE_FACTOR = 2;
export const QUIZ_IMPORT_BODY_OVERHEAD_BYTES = 1024;
export const QUIZ_IMPORT_BODY_LIMIT =
  QUIZ_MAX_FILE_BYTES * QUIZ_JSON_ESCAPE_FACTOR +
  QUIZ_IMPORT_BODY_OVERHEAD_BYTES;
