// Full GDPR export: ~45 queries without take per call, so the limit
// is low (the finance export has its own in finance.constants.ts).
export const DATA_EXPORT_PER_MINUTE = 2;

// Admin search (GET /users?q=): maximum text size.
export const USER_SEARCH_MAX_LENGTH = 100;
// Order by join date (GET /users?order=). 'desc' is the default.
export const USER_JOINED_ORDERS = ['asc', 'desc'] as const;
export type UserJoinedOrder = (typeof USER_JOINED_ORDERS)[number];
// Sort column (GET /users?sort=). 'joined' is the default.
export const USER_SORT_FIELDS = ['joined', 'name'] as const;
export type UserSortField = (typeof USER_SORT_FIELDS)[number];

// Login providers accepted in the path /users/:id/providers/:provider.
export const AUTH_PROVIDER = {
  google: 'google',
  github: 'github',
  discord: 'discord',
} as const;
export type AuthProvider = (typeof AUTH_PROVIDER)[keyof typeof AUTH_PROVIDER];

export const SELF_ROLE_CHANGE_MESSAGE =
  'You cannot change your own role. Ask another admin to do it.';
export const SELF_DELETE_MESSAGE =
  'You cannot delete your own account from here. Use "Delete account" in your Profile instead.';
export const SELF_SUSPEND_MESSAGE = 'You cannot suspend your own account.';
export const SELF_BAN_MESSAGE = 'You cannot ban your own account.';
export const SELF_REACTIVATE_MESSAGE =
  'You cannot reactivate your own account.';
