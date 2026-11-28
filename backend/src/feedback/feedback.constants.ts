// Requests per minute limits (see perMinute in common/throttle.util.ts).
export const FEEDBACK_CREATE_PER_MINUTE = 5;
export const FEEDBACK_MODERATE_PER_MINUTE = 30;
// Same limit as the admin reply it answers.
export const FEEDBACK_USER_REPLY_MAX_LENGTH = 2000;
// Paginated admin listing (GET /feedback with parameters).
export const FEEDBACK_PAGE_SIZE = 25;
export const FEEDBACK_PAGE_MAX = 100;
export const FEEDBACK_SEARCH_MAX_LENGTH = 100;
export const FEEDBACK_LANGUAGE_MAX_LENGTH = 10;
// 'answered' = the author replied to the admin reply (open or closed).
export const FEEDBACK_STATUS_FILTERS = [
  'open',
  'closed',
  'answered',
  'all',
] as const;
export type FeedbackStatusFilter = (typeof FEEDBACK_STATUS_FILTERS)[number];
export const SELF_MUTE_MESSAGE = 'You cannot mute your own account.';
