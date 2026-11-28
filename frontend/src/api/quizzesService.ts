import api from './client';
import type { Quiz, QuizQuestion } from '../lib/quizFormat';
import { canonicalQuizText } from '../lib/quizImport';
import type { QuizDiagram } from '../lib/quizDiagram';
import type { QuizMode, QuizStats } from '../lib/quizSession';

export type QuizAttemptModeApi = 'EXAM' | 'PRACTICE' | 'WRONG';

export const MODE_TO_API: Record<QuizMode, QuizAttemptModeApi> = {
  exam: 'EXAM',
  practice: 'PRACTICE',
  wrong: 'WRONG',
};

export interface QuizSummary {
  id: string;
  title: string;
  language: string;
  questionCount: number;
  lastScorePct: number | null;
  createdAt: string;
  // Date of the most recent attempt (only the list carries it); null = never taken.
  lastUsedAt?: string | null;
  // Copy of a shared quiz: who made it (only the author can share again).
  sharedBy?: { name: string } | null;
  // The author has an active share link.
  isShared?: boolean;
}

export interface QuizAttemptRecord {
  id: string;
  mode: QuizAttemptModeApi;
  total: number;
  correct: number;
  durationMs: number;
  // Planned questions; 0 in old attempts. Greater than total = partial.
  planned?: number;
  finishedAt: string;
}

export interface QuizDetail extends QuizSummary {
  secondsPerQuestion: number;
  topics: string[];
  questions: QuizQuestion[];
  figures: Record<string, QuizDiagram>;
  stats: QuizStats;
  attempts: QuizAttemptRecord[];
  // Calculation generators enabled in this quiz (lib/quizGenerators); old ones do not have it.
  generators?: string[];
  // Course and task being studied with this quiz (focus session).
  areaId?: string | null;
  taskId?: string | null;
  area?: { id: string; name: string } | null;
  task?: { id: string; title: string } | null;
}

export interface AttemptResult {
  questionId: string;
  correct: boolean;
  // Tempo ativo nesta pergunta (ms).
  timeMs?: number;
}

const url = (id: string) => `/quizzes/${encodeURIComponent(id)}`;

export const listQuizzes = async (): Promise<QuizSummary[]> => (await api.get<QuizSummary[]>('/quizzes')).data;

export const getQuiz = async (id: string): Promise<QuizDetail> => (await api.get<QuizDetail>(url(id))).data;

// Sends the canonical quiz text from checkQuizText, produced by the same function
// the server uses (canonicalQuizText, copy in backend/src/quizzes/quiz-check.ts):
// the server verifies everything again and rejects any differing byte.
export const importQuiz = async (quiz: Quiz): Promise<QuizSummary & { skipped: number }> =>
  (await api.post<QuizSummary & { skipped: number }>('/quizzes/import', { quizJson: canonicalQuizText(quiz) })).data;

export const renameQuiz = async (id: string, title: string): Promise<void> => {
  await api.patch(url(id), { title });
};

export const deleteQuiz = async (id: string): Promise<void> => {
  await api.delete(url(id));
};

export const submitQuizAttempt = async (
  id: string,
  mode: QuizMode,
  durationMs: number,
  results: AttemptResult[],
  planned: number,
): Promise<{ attempt: QuizAttemptRecord; stats: QuizStats; lastScorePct: number }> =>
  (await api.post(`${url(id)}/attempts`, { mode: MODE_TO_API[mode], durationMs, results, planned })).data;

// Deletes the attempt history of this quiz.
export const clearQuizAttempts = async (id: string): Promise<void> => {
  await api.delete(`${url(id)}/attempts`);
};

// Deletes a single attempt from the history.
export const deleteQuizAttempt = async (id: string, attemptId: string): Promise<void> => {
  await api.delete(`${url(id)}/attempts/${encodeURIComponent(attemptId)}`);
};

// Resets mastery (per-question statistics) to zero.
export const resetQuizStats = async (id: string): Promise<void> => {
  await api.delete(`${url(id)}/stats`);
};

// Removes questions from the wrong answers area (all, or just one).
export const dismissQuizWrong = async (id: string, questionId?: string): Promise<void> => {
  await api.delete(questionId ? `${url(id)}/wrong/${encodeURIComponent(questionId)}` : `${url(id)}/wrong`);
};

// Enables or disables the calculation generators of this quiz.
export const updateQuizGenerators = async (id: string, generators: string[]): Promise<void> => {
  await api.patch(url(id), { generators });
};

// Links the quiz to a course and (optionally) a task; null unlinks.
export const updateQuizLinks = async (id: string, links: { areaId: string | null; taskId: string | null }): Promise<void> => {
  await api.patch(url(id), links);
};

// Sharing only inside the app: the recipient joins and gets a copy on their account.
// There is no export of questions anywhere.
export interface QuizShareRecipient {
  id: string;
  userId: string;
  name: string;
  addedAt: string | null;
  createdAt: string;
}

export interface QuizShareStatus {
  token: string | null;
  copyCount: number;
  createdAt: string | null;
  recipients: QuizShareRecipient[];
}

export interface QuizSharePreview {
  title: string;
  ownerName: string;
  questionCount: number;
  topics: string[];
  language: string;
  generatorCount: number;
  isOwner: boolean;
  addedQuizId: string | null;
}

export interface QuizSharedWithMe {
  token: string;
  title: string;
  ownerName: string;
  questionCount: number;
  topics: string[];
  sharedAt: string;
  addedQuizId: string | null;
}

export interface MyQuizShare {
  quizId: string;
  title: string;
  token: string;
  copyCount: number;
  recipientCount: number;
  createdAt: string;
}

const sharedUrl = (token: string) => `/quizzes/shared/${encodeURIComponent(token)}`;

export const getQuizShare = async (id: string): Promise<QuizShareStatus> => (await api.get<QuizShareStatus>(`${url(id)}/share`)).data;

export const createQuizShare = async (id: string): Promise<QuizShareStatus> => (await api.post<QuizShareStatus>(`${url(id)}/share`)).data;

export const revokeQuizShare = async (id: string): Promise<void> => {
  await api.delete(`${url(id)}/share`);
};

export const shareQuizWithFriend = async (id: string, userId: string): Promise<QuizShareStatus> =>
  (await api.post<QuizShareStatus>(`${url(id)}/share/friends`, { userId })).data;

export const removeQuizShareRecipient = async (id: string, recipientId: string): Promise<void> => {
  await api.delete(`${url(id)}/share/friends/${encodeURIComponent(recipientId)}`);
};

export const previewSharedQuiz = async (token: string): Promise<QuizSharePreview> => (await api.get<QuizSharePreview>(sharedUrl(token))).data;

export const addSharedQuiz = async (token: string): Promise<{ id: string }> => (await api.post<{ id: string }>(`${sharedUrl(token)}/add`)).data;

export const getQuizzesSharedWithMe = async (): Promise<QuizSharedWithMe[]> => (await api.get<QuizSharedWithMe[]>('/quizzes/shared/with-me')).data;

export const getMyQuizShares = async (): Promise<MyQuizShare[]> => (await api.get<MyQuizShare[]>('/quizzes/shared/mine')).data;
