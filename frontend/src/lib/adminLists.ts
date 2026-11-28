import type { Role, User, UserStatus } from '../types/models';
import type { SortDirection } from './sortDirection';

// Pure logic of the admin lists (users, feedback): filters and page
// request. No React so it is testable.

export const ALL_FILTER = 'all';
export type AllOr<T extends string> = T | typeof ALL_FILTER;

export type UserSortKey = 'name' | 'joined';
export const USER_SORT_KEYS: UserSortKey[] = ['name', 'joined'];
export const USERS_PAGE_SIZE = 20;
// Must keep up with the backend USER_SEARCH_MAX_LENGTH (400 above this).
export const USER_SEARCH_MAX_LENGTH = 100;
export const USER_SEARCH_DEBOUNCE_MS = 300;

export const USER_ROLES: Role[] = ['ADMIN', 'USER'];
export const USER_STATUSES: UserStatus[] = ['ACTIVE', 'SUSPENDED', 'BANNED'];

export interface UserFilters {
  role: AllOr<Role>;
  status: AllOr<UserStatus>;
}

/** Parameters of GET /users (the backend refuses any others). */
export interface UsersPageQuery {
  q?: string;
  role?: Role;
  status?: UserStatus;
  sort: UserSortKey;
  order: SortDirection;
  limit: number;
  cursor?: string;
}

export interface UsersListCriteria extends UserFilters {
  search: string;
  sortKey: UserSortKey;
  direction: SortDirection;
}

/** Request for the 1st page. */
export function usersPageQuery({ search, role, status, sortKey, direction }: UsersListCriteria): UsersPageQuery {
  const q = search.trim().slice(0, USER_SEARCH_MAX_LENGTH).trim();
  return {
    ...(q ? { q } : {}),
    ...(role !== ALL_FILTER ? { role } : {}),
    ...(status !== ALL_FILTER ? { status } : {}),
    sort: sortKey,
    order: direction,
    limit: USERS_PAGE_SIZE,
  };
}

/** Appends the next page without repeating ids. */
export function appendById<T extends { id: string }>(current: readonly T[], next: readonly T[]): T[] {
  const seen = new Set(current.map((item) => item.id));
  return [...current, ...next.filter((item) => !seen.has(item.id))];
}

export function filterUsers(users: readonly User[], filters: UserFilters): User[] {
  return users.filter(
    (u) =>
      (filters.role === ALL_FILTER || u.role === filters.role) &&
      (filters.status === ALL_FILTER || (u.status ?? 'ACTIVE') === filters.status),
  );
}
