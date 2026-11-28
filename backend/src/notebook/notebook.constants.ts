// Per minute (and per user/IP) limits of the notebook routes.
export const NOTEBOOK_INVITES_PER_MINUTE = 10;
export const NOTEBOOK_ACCESS_REMOVALS_PER_MINUTE = 30;
export const NOTEBOOK_INVITE_RESPONSES_PER_MINUTE = 20;
export const NOTEBOOK_SHARE_READS_PER_MINUTE = 30;
export const NOTEBOOK_SHARE_ACCESS_REQUESTS_PER_MINUTE = 10;
export const NOTEBOOK_SHARE_EDITS_PER_MINUTE = 30;
export const NOTEBOOK_GRANT_REQUESTS_PER_MINUTE = 10;
export const NOTEBOOK_GRANT_DECISIONS_PER_MINUTE = 30;
export const NOTEBOOK_GRANT_READS_PER_MINUTE = 60;
// Deciding access requests (may send a push to the requester).
export const NOTEBOOK_ACCESS_DECISIONS_PER_MINUTE = 30;
// The palette searches on every keystroke (debounced): generous but finite limit.
export const NOTEBOOK_SEARCHES_PER_MINUTE = 60;

// Maximum class number (sanity; a school year has far fewer).
export const NOTEBOOK_CLASS_NUMBER_MAX = 9999;

// Moving an entry to another course.
export const NOTEBOOK_MOVES_PER_MINUTE = 20;
