import type { QuizSummary } from '../api/quizzesService';

// Sorting of the quiz list. Pure and offline.

export const QUIZ_SORTS = ['used', 'recent', 'score', 'title'] as const;
export type QuizSort = (typeof QUIZ_SORTS)[number];

export const DEFAULT_QUIZ_SORT: QuizSort = 'used';

type SortableQuiz = Pick<QuizSummary, 'title' | 'createdAt' | 'lastScorePct' | 'lastUsedAt'>;

// No score (never taken) always goes last; ties are ordered by date.
const byRecent = (a: SortableQuiz, b: SortableQuiz) => b.createdAt.localeCompare(a.createdAt);

// Never taken: the creation date counts (a new import shows at the top).
const activity = (q: SortableQuiz) => q.lastUsedAt ?? q.createdAt;

const COMPARATORS: Record<QuizSort, (a: SortableQuiz, b: SortableQuiz) => number> = {
  used: (a, b) => activity(b).localeCompare(activity(a)),
  recent: byRecent,
  score: (a, b) => {
    if (a.lastScorePct === null && b.lastScorePct === null) return byRecent(a, b);
    if (a.lastScorePct === null) return 1;
    if (b.lastScorePct === null) return -1;
    return b.lastScorePct - a.lastScorePct || byRecent(a, b);
  },
  title: (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true }),
};

/** Sorted copy; never changes the original list. */
export function sortQuizzes<T extends SortableQuiz>(quizzes: readonly T[], sort: QuizSort): T[] {
  return [...quizzes].sort(COMPARATORS[sort]);
}
