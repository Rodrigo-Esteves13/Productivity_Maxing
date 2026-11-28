import {
  json,
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from 'express';
import type { ImportQuizDto } from './dto/quiz.dto';
import { QUIZ_IMPORT_BODY_LIMIT, QUIZ_IMPORT_PATH } from './quizzes.constants';

const IMPORT_METHOD = 'POST';
// Only key accepted in the import body (see ImportQuizDto).
const IMPORT_BODY_KEY: keyof ImportQuizDto = 'quizJson';
// Key of the top level value in the final call of the JSON.parse reviver.
const ROOT_KEY = '';

// Uses `parser` (the JSON one with the larger limit) only on the exact POST to
// QUIZ_IMPORT_PATH: no prefix ("/quizzes/import/x") nor different capitalization.
// Other requests go on to the global parser, with the default limit.
// Returns an anonymous function on purpose: Nest only registers its JSON parser
// if there is not already a layer named "jsonParser", and the express json() has
// that name (without the wrapper, all other routes were left without a body).
export function quizImportBodyOnly(parser: RequestHandler): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method === IMPORT_METHOD && req.path === QUIZ_IMPORT_PATH) {
      parser(req, res, next);
      return;
    }
    next();
  };
}

// JSON reviver of the import. The valid body is only { quizJson: text }, so
// no nested object or list gets through (they become null) and a body of another
// shape becomes {} (the DTO rejects it with 400). This way ValidationPipe never sees a
// wide or deep object: class-transformer is quadratic on wide objects
// (110k keys: ~4.6 s) and blows the stack on deeply nested lists.
export function importBodyReviver(key: string, value: unknown): unknown {
  const isObject = typeof value === 'object' && value !== null;
  if (key !== ROOT_KEY) return isObject ? null : value;
  const keys = isObject && !Array.isArray(value) ? Object.keys(value) : [];
  return keys.length === 1 && keys[0] === IMPORT_BODY_KEY ? value : {};
}

// Parser of the import body, for main.ts (before the global parser).
export function createQuizImportBodyParser(): RequestHandler {
  return quizImportBodyOnly(
    json({ limit: QUIZ_IMPORT_BODY_LIMIT, reviver: importBodyReviver }),
  );
}
