// src/api/calendarService.ts
import api from './client';

export interface CalendarStatus {
  connected: boolean;
}

export interface CalendarSyncResult {
  googleCalendarEventId: string | null;
}

export const getCalendarStatus = async (): Promise<CalendarStatus> => {
  const response = await api.get<CalendarStatus>('/calendar/status');
  return response.data;
};

export const syncTaskToCalendar = async (
  taskId: string,
): Promise<CalendarSyncResult> => {
  const response = await api.post<CalendarSyncResult>(
    `/calendar/tasks/${taskId}/sync`,
  );
  return response.data;
};

export const unsyncTaskFromCalendar = async (
  taskId: string,
): Promise<CalendarSyncResult> => {
  const response = await api.delete<CalendarSyncResult>(
    `/calendar/tasks/${taskId}/sync`,
  );
  return response.data;
};

// Issue #38: revokes the Calendar access (Google login keeps
// working, only the Calendar refresh token/scope is removed).
export const disconnectGoogleCalendar = async (): Promise<void> => {
  await api.delete('/auth/google/calendar');
};

// -- Full schedule sync (classes, shifts, trips, study blocks) ----

export type SyncAction = 'create' | 'update' | 'remove';

export interface SchedulePreviewItem {
  action: SyncAction;
  title: string;
  date: string;
  startMinutes: number;
  endMinutes: number;
}

export interface SchedulePreview {
  create: number;
  update: number;
  remove: number;
  unchanged: number;
  withinLimit: boolean;
  days: number;
  items: SchedulePreviewItem[];
  hiddenCount: number;
}

export interface ScheduleSyncResult {
  created: number;
  updated: number;
  deleted: number;
  unchanged: number;
  failed: number;
}

export interface RemoveAllResult {
  deleted: number;
  failed: number;
  remaining: number;
}

// The window (14 days) is decided by the server: the user does not choose it.
export const previewScheduleSync = async (): Promise<SchedulePreview> => {
  const response = await api.get<SchedulePreview>('/calendar/schedule/preview');
  return response.data;
};

export const syncSchedule = async (): Promise<ScheduleSyncResult> => {
  const response = await api.post<ScheduleSyncResult>('/calendar/schedule/sync', {});
  return response.data;
};

const removeSyncedScheduleBatch = async (): Promise<RemoveAllResult> => {
  const response = await api.delete<RemoveAllResult>('/calendar/schedule');
  return response.data;
};

// Batch limit per click: the backend deletes up to 500 per request.
const MAX_REMOVE_BATCHES = 20;

// "Remove all" at once: repeats batches while there are events and the previous
// batch deleted some (without progress, stops and shows what is left).
export const removeSyncedSchedule = async (): Promise<RemoveAllResult> => {
  const total: RemoveAllResult = { deleted: 0, failed: 0, remaining: 0 };
  for (let batch = 0; batch < MAX_REMOVE_BATCHES; batch++) {
    const result = await removeSyncedScheduleBatch();
    total.deleted += result.deleted;
    total.failed = result.failed;
    total.remaining = result.remaining;
    if (result.remaining === 0 || result.deleted === 0) break;
  }
  return total;
};
