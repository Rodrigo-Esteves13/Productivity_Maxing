// Common base of the check: field reading, reserved ids and clean text.

import { foldText } from './textSearch';
import type { QuizDiagram } from './quizDiagram';
import { cleanQuizText } from './quizText';

// Keys that can never appear (prototype pollution), not even as ids.
export const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
// Question and figure ids are used as keys (statistics, figures): never a
// name inherited from Object.prototype ("toString", "valueOf", "hasOwnProperty"...).
export const isReservedId = (id: string): boolean =>
  FORBIDDEN_KEYS.has(id) || id in Object.prototype;

export interface Counters {
  dangerous: number;
  badLinks: number;
  // Rejected figures, parts removed from figures and references with no figure.
  badFigures: number;
}

// Figures read from the quiz: id -> canonical diagram. The used ones go into the final quiz.
export type Figures = Map<string, QuizDiagram>;

export type Json = Record<string, unknown>;

export const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
export const pick = (obj: Json, ...keys: string[]): unknown => keys.map((k) => obj[k]).find((v) => v !== undefined);

// Cleaned text: known HTML becomes minimal markdown, the rest is dropped.
export function sanitizeQuizText(raw: unknown, max: number, counters?: Counters, multiline = true): string {
  const { text, dangerous } = cleanQuizText(raw, max, { multiline, markdown: true });
  if (dangerous && counters) counters.dangerous += 1;
  return text;
}

export const intList = (raw: unknown): number[] =>
  (Array.isArray(raw) ? raw : [raw]).filter((n): n is number => Number.isInteger(n));

export const textList = (raw: unknown, max: number, counters: Counters): string[] =>
  Array.isArray(raw) ? raw.map((v) => sanitizeQuizText(v, max, counters)) : [];

export const unique = (values: string[]) => new Set(values.map((v) => foldText(v))).size === values.length;
