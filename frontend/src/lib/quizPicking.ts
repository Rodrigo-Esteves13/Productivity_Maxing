// Question selection: exam, practice, wrong ones and sets.

import type { Quiz, QuizKind, QuizQuestion } from './quizFormat';
import { type QuestionStat, type QuizStats, statOf } from './quizSessionTypes';
import { type Rand, shuffle } from './quizGrading';

// Weights of the exam selection (as in the example quiz).
export const EXAM_WEIGHT = {
  unseen: 1.2,
  lastWrong: 2.5,
  perWrong: 0.6,
  perRight: 0.15,
  inWrongList: 1.5,
  lastExam: -2,
} as const;

export interface ExamPickOptions {
  // Gives priority to what you missed and what you have not seen yet.
  weak?: boolean;
  stats?: QuizStats;
  // Questions from the previous exam: sent to the back of the queue.
  avoid?: readonly string[];
}

// Exam balanced by topic: takes one question from each topic in turn,
// each topic sorted by weight (random, weak points, previous exam).
export function pickExam(quiz: Quiz, size: number, rand: Rand = Math.random, options: ExamPickOptions = {}): QuizQuestion[] {
  const stats = options.stats ?? {};
  const avoid = new Set(options.avoid ?? []);
  const weight = (q: QuizQuestion) => {
    let w = rand();
    const s = statOf(stats, q.id);
    if (options.weak) {
      if (!s) w += EXAM_WEIGHT.unseen;
      else {
        if (!s.last) w += EXAM_WEIGHT.lastWrong;
        w += Math.max(0, s.seen - s.correct) * EXAM_WEIGHT.perWrong - s.correct * EXAM_WEIGHT.perRight;
        if (!s.last && !s.dismissed) w += EXAM_WEIGHT.inWrongList;
      }
    }
    if (avoid.has(q.id)) w += EXAM_WEIGHT.lastExam;
    return w;
  };
  const byTopic = new Map<string, { w: number; q: QuizQuestion }[]>();
  quiz.questions.forEach((q) => {
    const list = byTopic.get(q.topic) ?? [];
    list.push({ w: weight(q), q });
    byTopic.set(q.topic, list);
  });
  const queues = shuffle([...byTopic.values()], rand).map((list) => list.sort((a, b) => b.w - a.w).map((x) => x.q));
  const out: QuizQuestion[] = [];
  const limit = Math.min(size, quiz.questions.length);
  for (let round = 0; out.length < limit; round += 1) {
    queues.forEach((queue) => {
      if (out.length < limit && round < queue.length) out.push(queue[round]);
    });
  }
  return shuffle(out, rand);
}

export function pickPractice(quiz: Quiz, topics: string[], kinds: QuizKind[], size: number, rand: Rand = Math.random): QuizQuestion[] {
  const pool = quiz.questions.filter(
    (q) => (topics.length === 0 || topics.includes(q.topic)) && (kinds.length === 0 || kinds.includes(q.kind)),
  );
  return shuffle(pool, rand).slice(0, size);
}

export const timesWrong = (s: QuestionStat | undefined): number => (s ? Math.max(0, s.seen - s.correct) : 0);

// Wrong-answers area: missed last time and not removed from the list. The ones you missed
// most often first, then the most recent.
export function wrongQuestions(quiz: Quiz, stats: QuizStats): QuizQuestion[] {
  const inList = quiz.questions.filter((q) => {
    const s = statOf(stats, q.id);
    return s?.last === false && !s.dismissed;
  });
  return inList.sort((a, b) => {
    const sa = statOf(stats, a.id);
    const sb = statOf(stats, b.id);
    return timesWrong(sb) - timesWrong(sa) || (sb?.wrongAt ?? 0) - (sa?.wrongAt ?? 0);
  });
}

// Question set the exam and practice pick from.
export type QuestionPool = 'all' | 'unseen' | 'wrong' | 'unseenWrong';
export const QUESTION_POOLS: QuestionPool[] = ['all', 'unseen', 'wrong', 'unseenWrong'];

const isUnseen = (stats: QuizStats, id: string) => (statOf(stats, id)?.seen ?? 0) === 0;

// Never seen, only the wrong ones (wrong-answers area) or both together.
export function poolQuestions(quiz: Quiz, stats: QuizStats, pool: QuestionPool): QuizQuestion[] {
  if (pool === 'all') return quiz.questions;
  const wrong = new Set(wrongQuestions(quiz, stats).map((q) => q.id));
  return quiz.questions.filter((q) => {
    const unseen = isUnseen(stats, q.id);
    if (pool === 'unseen') return unseen;
    if (pool === 'wrong') return wrong.has(q.id);
    return unseen || wrong.has(q.id);
  });
}
