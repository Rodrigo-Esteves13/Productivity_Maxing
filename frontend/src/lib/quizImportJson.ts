// JSON reading (plain or inside a chat block) and structure limits.

import { QUIZ_MAX_DEPTH } from './quizFormat';
import { stripUnsafeChars } from './quizText';
import { FORBIDDEN_KEYS, isObject } from './quizImportShared';

// ```json block from a chat reply (found with indexOf, no regex).
const FENCE = '```';
const FENCE_LANG = 'json';
const CLOSING_FENCE = `\n${FENCE}`;
const WHITESPACE = /\s/;

export function depthOk(value: unknown, depth = 0): boolean {
  if (depth > QUIZ_MAX_DEPTH) return false;
  if (Array.isArray(value)) return value.every((v) => depthOk(v, depth + 1));
  if (isObject(value)) return Object.values(value).every((v) => depthOk(v, depth + 1));
  return true;
}

export function hasForbiddenKey(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasForbiddenKey);
  if (!isObject(value)) return false;
  return Object.keys(value).some((k) => FORBIDDEN_KEYS.has(k) || hasForbiddenKey(value[k]));
}

// Content of the first ```json (or ```) block with a line break after the
// opening, up to the next "\n```". Linear: each part of the text is read once
// (a regex with [\s\S]*? would walk the text again at every opening).
function fencedBlock(text: string): string | null {
  for (let open = text.indexOf(FENCE); open !== -1; open = text.indexOf(FENCE, open + 1)) {
    let i = open + FENCE.length;
    const lang = text.slice(i, i + FENCE_LANG.length);
    if (lang.toLowerCase() === FENCE_LANG) i += FENCE_LANG.length;
    // The content starts after the last line break of the following whitespace.
    let start = -1;
    for (; i < text.length && WHITESPACE.test(text[i]); i += 1) if (text[i] === '\n') start = i + 1;
    if (start !== -1) {
      // No closing after this opening means none after the following ones either.
      const end = text.indexOf(CLOSING_FENCE, start);
      return end === -1 ? null : text.slice(start, end);
    }
  }
  return null;
}

// Plain JSON, or inside a ```json block (reply pasted from a chat).
export function parseQuizJson(text: string): unknown {
  const clean = stripUnsafeChars(text).trim();
  try {
    return JSON.parse(clean);
  } catch {
    const fenced = fencedBlock(clean);
    if (fenced === null) return undefined;
    try {
      return JSON.parse(fenced);
    } catch {
      return undefined;
    }
  }
}
