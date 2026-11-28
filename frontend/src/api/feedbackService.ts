import api from './client';
import type { FeedbackCategory, FeedbackItem, MyFeedbackItem } from '../types/models';

export async function sendFeedback(input: {
  category: FeedbackCategory;
  rating?: number;
  message: string;
  language: string;
  page: string;
}): Promise<void> {
  await api.post('/feedback', input);
}

// What the user sent, with the admin replies.
export async function getMyFeedback(): Promise<MyFeedbackItem[]> {
  const response = await api.get<MyFeedbackItem[]>('/feedback/mine');
  return response.data;
}

// Admin
// Equal to FEEDBACK_REPLY_MAX_LENGTH in the backend (moderate-feedback.dto.ts).
export const FEEDBACK_REPLY_MAX_LENGTH = 2000;
// Items per page and maximum search size (feedback.constants.ts).
export const FEEDBACK_PAGE_SIZE = 25;
export const FEEDBACK_SEARCH_MAX_LENGTH = 100;

// 'answered': the author replied to the admin reply.
export type FeedbackFilter = 'open' | 'closed' | 'answered' | 'all';

export interface FeedbackPageQuery {
  status: FeedbackFilter;
  skip: number;
  take: number;
  q?: string;
  category?: FeedbackCategory;
  language?: string;
}

export interface FeedbackPage {
  total: number;
  items: FeedbackItem[];
  // By status, already with search, category and language applied.
  counts: Record<FeedbackFilter, number>;
  // All languages with feedback.
  languages: string[];
}

// Server-side filters and pagination.
export async function getFeedbackPage(query: FeedbackPageQuery, signal?: AbortSignal): Promise<FeedbackPage> {
  const response = await api.get<FeedbackPage>('/feedback', { params: query, signal });
  return response.data;
}

export async function setFeedbackResolved(id: string, isResolved: boolean): Promise<FeedbackItem> {
  const response = await api.patch<FeedbackItem>(`/feedback/${id}/resolved`, { isResolved });
  return response.data;
}

// Reply the author sees on /my-feedback (and gets a push notice).
export async function replyToFeedback(
  id: string,
  input: { message: string; resolve: boolean },
): Promise<FeedbackItem> {
  const response = await api.post<FeedbackItem>(`/feedback/${id}/reply`, input);
  return response.data;
}

// Closes as declined; the reason (optional) reaches the author.
export async function rejectFeedback(id: string, reason?: string): Promise<FeedbackItem> {
  const response = await api.post<FeedbackItem>(`/feedback/${id}/reject`, { reason });
  return response.data;
}

// Blocks (or allows again) a user from sending feedback, without banning the account.
export async function setFeedbackMuted(userId: string, muted: boolean): Promise<void> {
  await api.patch(`/feedback/users/${userId}/muted`, { muted });
}

// Text limits, equal to the backend ones (create-feedback.dto.ts).
export const FEEDBACK_MESSAGE_MIN_LENGTH = 3;
export const FEEDBACK_MESSAGE_MAX_LENGTH = 2000;

// The author fixes the text while it is open and without a reply.
export async function updateMyFeedback(id: string, message: string): Promise<void> {
  await api.patch(`/feedback/mine/${encodeURIComponent(id)}`, { message });
}

// The author answers the admin reply (sending again edits the answer).
export async function replyToAdminReply(id: string, message: string): Promise<void> {
  await api.patch(`/feedback/mine/${encodeURIComponent(id)}/reply`, { message });
}

// Deletes a feedback of its own author (the backend refuses others').
export async function deleteMyFeedback(id: string): Promise<void> {
  await api.delete(`/feedback/mine/${id}`);
}
