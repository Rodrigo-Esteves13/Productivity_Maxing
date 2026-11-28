import type { FeedbackCategory, FeedbackItem } from '../../types/models';

// Feedback category -> i18n key (the same as the submission form).
export const FEEDBACK_CATEGORY_KEY: Record<FeedbackCategory, string> = {
  BUG: 'feedback.category.bug',
  IDEA: 'feedback.category.idea',
  TRANSLATION: 'feedback.category.translation',
  CONFUSING: 'feedback.category.confusing',
  OTHER: 'feedback.category.other',
};
export const FEEDBACK_CATEGORIES = Object.keys(FEEDBACK_CATEGORY_KEY) as FeedbackCategory[];

// Displayed status of a feedback (admin and author use the same): i18n key.
type StatusKey = 'feedback.status.open' | 'feedback.status.replied' | 'feedback.status.done' | 'feedback.status.rejected';

export const FEEDBACK_STATUS_CLASS: Record<StatusKey, string> = {
  'feedback.status.open': 'border-violet-600 text-violet-300',
  'feedback.status.replied': 'border-sky-700 text-sky-300',
  'feedback.status.done': 'border-neutral-600 text-neutral-300',
  'feedback.status.rejected': 'border-red-800 text-red-300',
};

const RESOLUTION_KEY: Record<NonNullable<FeedbackItem['resolution']>, StatusKey> = {
  DONE: 'feedback.status.done',
  REJECTED: 'feedback.status.rejected',
};

// The author only edits while nobody has closed or replied (the backend repeats the rule).
export function canEditFeedback(
  item: Pick<FeedbackItem, 'isResolved' | 'resolution' | 'adminReply'>,
): boolean {
  return !item.isResolved && !item.resolution && !item.adminReply;
}

export function feedbackStatusKey(
  item: Pick<FeedbackItem, 'isResolved' | 'resolution' | 'adminReply'>,
): StatusKey {
  if (item.resolution) return RESOLUTION_KEY[item.resolution];
  // Ones closed before `resolution` existed count as handled.
  if (item.isResolved) return 'feedback.status.done';
  return item.adminReply ? 'feedback.status.replied' : 'feedback.status.open';
}
