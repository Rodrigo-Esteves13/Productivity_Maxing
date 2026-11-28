// App paths in a single place (the backend has the same in
// common/app-links.util.ts for push notifications).

export type SocialTab = 'requests' | 'friends' | 'shared' | 'mine';

export const socialTabPath = (tab: SocialTab): string => `/social?tab=${tab}`;

export const friendPath = (userId: string): string => `/social/friends/${encodeURIComponent(userId)}`;

export const friendNotesPath = (userId: string): string => `/social/notes/${encodeURIComponent(userId)}`;

export const sharedNotePath = (token: string): string => `/shared/${encodeURIComponent(token)}`;

export const quizPath = (quizId: string): string => `/quizzes/${encodeURIComponent(quizId)}`;

/** Shared quiz: only opens when signed in and puts a copy in the account. */
export const sharedQuizPath = (token: string): string => `/quizzes/shared/${encodeURIComponent(token)}`;

/** Opens the note in your notebook; with share, also opens the sharing panel. */
export const notebookEntryPath = (entryId: string, { share = false } = {}): string =>
  `/notebook?entry=${encodeURIComponent(entryId)}${share ? '&share=1' : ''}`;

/** Admin: profile of an account (friend code and connections). */
export const adminUserPath = (userId: string): string => `/users/${encodeURIComponent(userId)}`;

export const PADS_PATH = '/pad';
export const PADS_ADMIN_PATH = '/pads-admin';
export const padPath = (slug: string): string => `${PADS_PATH}/${encodeURIComponent(slug)}`;

export const CLASS_GROUPS_PATH = '/classes';
export const classGroupPath = (classGroupId: string): string => `${CLASS_GROUPS_PATH}/${encodeURIComponent(classGroupId)}`;
export const classGroupNotePath = (classGroupId: string, noteId: string): string =>
  `${classGroupPath(classGroupId)}/notes/${encodeURIComponent(noteId)}`;
export const classGroupLinkedEntryPath = (classGroupId: string, linkId: string, entryId: string): string =>
  `${classGroupPath(classGroupId)}/subjects/${encodeURIComponent(linkId)}/${encodeURIComponent(entryId)}`;

/** Login that returns to `returnTo` after signing in (see Login.tsx). */
export const loginPathReturningTo = (returnTo: string): string => `/login?redirect=${encodeURIComponent(returnTo)}`;

/** Authentication paths: never used as a destination after login. */
const AUTH_PATH_PREFIXES = ['/login', '/register', '/forgot-password', '/reset-password', '/verify-email', '/set-password', '/auth'];

/**
 * Login to send a session that ended midway to: keeps the current page
 * (path + query) so Login can return to it. Without a useful destination (root or
 * authentication pages) it stays the plain /login.
 */
export const loginPathAfterSessionEnded = (pathname: string, search = ''): string => {
  const isAuthPath = AUTH_PATH_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
  if (pathname === '/' || isAuthPath) return '/login';
  return loginPathReturningTo(pathname + search);
};
