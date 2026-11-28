import { MS_PER_DAY } from '../common/time.constants';

// Pad name in the URL (/pad/<slug>): lowercase, digits, - and _. Always
// stored in lowercase, so /pad/Fisica and /pad/fisica are the same.
export const PAD_SLUG_PATTERN = /^[a-z0-9][a-z0-9_-]{0,99}$/;
export const PAD_SLUG_MAX_LENGTH = 100;
export const PAD_MAX_CONTENT_LENGTH = 100_000;
// Without an account the pad is smaller: the endpoint is public (abuse, space).
export const PAD_ANON_MAX_CONTENT_LENGTH = 20_000;

// Autosave with debounce in the frontend + polling while the page is open.
// Per IP; without a session the save limit is lower.
export const PAD_WRITES_PER_MINUTE = 120;
export const PAD_ANON_WRITES_PER_MINUTE = 30;
export const PAD_READS_PER_MINUTE = 120;
export const PAD_LOCKS_PER_MINUTE = 20;

// Pads without edits for this long are deleted (locked ones are not).
export const PAD_EXPIRY_DAYS = 90;
export const PAD_EXPIRY_MS = PAD_EXPIRY_DAYS * MS_PER_DAY;

// Moderation (admin): most recent pads and how much of the text to show in the list.
export const ADMIN_PADS_PAGE_SIZE = 100;
export const ADMIN_PAD_PREVIEW_LENGTH = 200;
// Listagens admin paginadas (pads e origens bloqueadas).
export const ADMIN_PADS_LIST_PAGE_SIZE = 20;
export const ADMIN_BLOCKED_SOURCES_PAGE_SIZE = 20;
export const ADMIN_PADS_PAGE_MAX = 100;
export const ADMIN_PAD_DELETES_PER_MINUTE = 30;
