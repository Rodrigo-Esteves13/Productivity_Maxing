// src/api/userService.ts
import api from './client';
import type { UsersPageQuery } from '../lib/adminLists';
import type { User, Role, CommuteMode } from '../types/models';

// USER ENDPOINTS
export const getUserProfile = async (): Promise<User> => {
    const response = await api.get<User>('/auth/me');
  return response.data;
};

// Updates the name of the authenticated user.
export const updateUserProfile = async (data: {
  name?: string;
  // null clears the stored value (undefined = do not touch).
  commuteMinutes?: number | null;
  commuteMode?: CommuteMode;
  homeAddress?: string | null;
  campusAddress?: string | null;
  quietHoursStart?: number | null;
  quietHoursEnd?: number | null;
  deadlineEmailReminders?: boolean;
  deadlinePushReminders?: boolean;
  mutedPushKinds?: string[];
  spacedReviewsEnabled?: boolean;
  notesPrivateByDefault?: boolean;
}): Promise<User> => {
  const response = await api.patch<User>('/auth/me', data);
  return response.data;
};

// Uploads a new profile photo (multipart/form-data). The backend
// handles the upload to Supabase Storage and returns the already updated User
// with the new avatarUrl.
export const uploadAvatar = async (file: File): Promise<User> => {
  const formData = new FormData();
  formData.append('avatar', file);

  const response = await api.post<User>('/auth/me/avatar', formData, {
    // The axios client has a fixed default 'Content-Type: application/json';
    // by setting undefined here, we let the browser set the correct multipart
    // boundary automatically.
    headers: { 'Content-Type': undefined },
  });
  return response.data;
};

// Removes the current profile photo (shows the initials again).
export const removeAvatar = async (): Promise<User> => {
  const response = await api.delete<User>('/auth/me/avatar');
  return response.data;
};

export const deleteAccount = async (): Promise<void> => {
  await api.delete('/auth/me');
};

// ADMIN USER MANAGEMENT ENDPOINTS (all require ADMIN in the backend)

// A page of users (search, filters and order on the
// server). `cursor` is the nextCursor of the previous page.
export const getUsersPage = async (
  query: UsersPageQuery,
  signal?: AbortSignal,
): Promise<{ items: User[]; nextCursor: string | null }> => {
  const response = await api.get<{ items: User[]; nextCursor: string | null }>('/users', {
    params: { ...query, paginated: true },
    signal,
  });
  return response.data;
};

// Changes another user's name and/or role. The backend refuses if you are
// trying to change your own role (avoids being left without any active admin).
export const updateUser = async (
  id: string,
  data: { name?: string; role?: Role },
): Promise<User> => {
  const response = await api.patch<User>(`/users/${id}`, data);
  return response.data;
};

// Permanently deletes another user's account. The backend refuses if you
// try to delete your own account here (use "Delete account" in the
// Profile for that).
export const deleteUser = async (id: string): Promise<void> => {
  await api.delete(`/users/${id}`);
};

// Temporary suspension (the backend requires `until` in the future and a non-empty
// `reason`); the backend refuses it against the admin's own account.
export const suspendUser = async (
  id: string,
  data: { reason: string; until: string },
): Promise<User> => {
  const response = await api.post<User>(`/users/${id}/suspend`, data);
  return response.data;
};

// Permanent ban, same "not against yourself" rule.
export const banUser = async (id: string, reason: string): Promise<User> => {
  const response = await api.post<User>(`/users/${id}/ban`, { reason });
  return response.data;
};

// Lifts a ban or ends a suspension early, going back to
// ACTIVE.
export const reactivateUser = async (id: string): Promise<User> => {
  const response = await api.post<User>(`/users/${id}/reactivate`);
  return response.data;
};

// Data export (GDPR portability) of a user, used both
// for an admin to export anyone's data and for the user to
// export their own. Returns the complete JSON ready to download.
export const exportUserData = async (id: string): Promise<Record<string, unknown>> => {
  const response = await api.get<Record<string, unknown>>(`/users/${id}/export`);
  return response.data;
};

export const exportMyData = async (): Promise<unknown> => {
  const response = await api.get('/users/me/export');
  return response.data;
};
