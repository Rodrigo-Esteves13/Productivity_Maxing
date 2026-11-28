export type ScheduleEventKind =
  | 'class'
  | 'work'
  | 'event'
  | 'travel'
  | 'study'
  | 'study_overtime'
  | 'holiday';

// An event that SHOULD exist in Google Calendar, computed from the
// timetable, the shifts and the study plan.
export interface DesiredEvent {
  // Stable identity across syncs (never the Google id): it is what makes it
  // possible to know whether we already created an event, and to update it
  // instead of duplicating it.
  sourceKey: string;
  kind: ScheduleEventKind;
  date: string; // YYYY-MM-DD, Lisbon time
  startMinutes: number;
  endMinutes: number;
  title: string;
  description: string | null;
  location: string | null;
  contentHash: string;
}

// CalendarSyncedEvent row, with the date already as a day key.
export interface ExistingSyncedEvent {
  id: string;
  sourceKey: string;
  googleEventId: string;
  contentHash: string;
  date: string;
  startMinutes: number;
  endMinutes: number;
  title: string;
}

export interface SyncDiff {
  toCreate: DesiredEvent[];
  toUpdate: { desired: DesiredEvent; existing: ExistingSyncedEvent }[];
  toDelete: ExistingSyncedEvent[];
  unchangedCount: number;
}

export type SyncAction = 'create' | 'update' | 'remove';

// One line of the confirmation modal: what will happen to which event.
export interface SyncPreviewItem {
  action: SyncAction;
  title: string;
  date: string; // YYYY-MM-DD
  startMinutes: number;
  endMinutes: number;
}

export interface SyncPreview {
  create: number;
  update: number;
  remove: number;
  unchanged: number;
  // false when the number of changes exceeds the per sync limit.
  withinLimit: boolean;
  days: number;
  // First MAX_PREVIEW_ITEMS affected events, by date; the rest only
  // show up in `hiddenCount` (the modal does not need 200 lines).
  items: SyncPreviewItem[];
  hiddenCount: number;
}

export interface SyncResult {
  created: number;
  updated: number;
  deleted: number;
  unchanged: number;
  failed: number;
}
