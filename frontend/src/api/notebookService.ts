// src/api/notebookService.ts
import axios from 'axios';
import api from './client';
import type {
  CanvasLink,
  CanvasShape,
  CanvasTextItem,
  DetectClassResult,
  NotebookAttachment,
  NotebookEntry,
  NotebookEntrySummary,
  NotebookEntryType,
  NotebookPhoto,
  NotebookSearchResult,
  NotebookTable,
  ScheduleLinkResult,
  Stroke,
  UsefulLink,
} from '../types/models';
import { fetchAllPages } from './fetchAllPages';

export interface CreateNotebookEntryPayload {
  areaId: string;
  classOccurrenceId?: string;
  title: string;
  entryType?: NotebookEntryType;
  classNumber?: number;
  textContent?: string;
  drawingStrokes?: Stroke[];
  tables?: NotebookTable[];
  canvasShapes?: CanvasShape[];
  canvasLinks?: CanvasLink[];
  canvasTexts?: CanvasTextItem[];
  usefulLinks?: UsefulLink[];
  canvasHeight?: number;
  date: string;
}

export type UpdateNotebookEntryPayload = Partial<
  Omit<CreateNotebookEntryPayload, 'areaId' | 'classOccurrenceId' | 'classNumber'>
> & {
  // null clears the number (empty field or type other than CLASS); undefined
  // disappeared in the JSON and the old number stayed saved.
  classNumber?: number | null;
  // Edit only: creation follows User.notesPrivateByDefault.
  privateFromFriends?: boolean;
  // updatedAt of the opened version: if the entry changed meanwhile (co-owner,
  // another tab) the backend responds 409 with the current version.
  baseUpdatedAt?: string;
};

// The course list without the entry content (see NotebookEntrySummary).
export const getNotebookEntrySummaries = async (areaId: string): Promise<NotebookEntrySummary[]> => {
  return fetchAllPages<NotebookEntrySummary>('/notebook/entry-summaries', { areaId });
};

// All entries of the course with full content, at once. Heavy
// (drawings of all classes): only for exporting the course, never for the list.
export const getNotebookEntriesFull = async (areaId: string): Promise<NotebookEntry[]> => {
  return fetchAllPages<NotebookEntry>('/notebook/entries', { areaId });
};

// Ids of the photos and attachments of an entry (cheap, no signed URLs).
export const getNotebookEntryMediaIds = async (
  id: string,
): Promise<{ photoIds: string[]; attachmentIds: string[] }> =>
  (await api.get<{ photoIds: string[]; attachmentIds: string[] }>(`/notebook/entries/${id}/media-ids`)).data;

export const getNotebookEntry = async (id: string): Promise<NotebookEntry> => {
  const response = await api.get<NotebookEntry>(`/notebook/entries/${id}`);
  return response.data;
};

export const createNotebookEntry = async (
  payload: CreateNotebookEntryPayload,
): Promise<NotebookEntry> => {
  const response = await api.post<NotebookEntry>('/notebook/entries', payload);
  return response.data;
};

export const updateNotebookEntry = async (
  id: string,
  payload: UpdateNotebookEntryPayload,
): Promise<NotebookEntry> => {
  const response = await api.patch<NotebookEntry>(`/notebook/entries/${id}`, payload);
  return response.data;
};

export const moveNotebookEntry = async (id: string, areaId: string): Promise<NotebookEntry> =>
  (await api.patch<NotebookEntry>(`/notebook/entries/${id}/area`, { areaId })).data;

export const deleteNotebookEntry = async (id: string): Promise<void> => {
  await api.delete(`/notebook/entries/${id}`);
};

// multipart/form-data, same pattern as uploadAvatar in userService.ts.
export const uploadNotebookPhoto = async (
  entryId: string,
  file: File,
): Promise<NotebookPhoto> => {
  const formData = new FormData();
  formData.append('photo', file);
  const response = await api.post<NotebookPhoto>(
    `/notebook/entries/${entryId}/photos`,
    formData,
    { headers: { 'Content-Type': 'multipart/form-data' } },
  );
  return response.data;
};

export const deleteNotebookPhoto = async (
  entryId: string,
  photoId: string,
): Promise<void> => {
  await api.delete(`/notebook/entries/${entryId}/photos/${photoId}`);
};

// multipart/form-data, same pattern as uploadNotebookPhoto above: the
// backend validates the real file type (magic bytes, or for
// plain text the absence of binary bytes), the extension only serves as
// a hint for that text case.
export const uploadNotebookAttachment = async (
  entryId: string,
  file: File,
): Promise<NotebookAttachment> => {
  const formData = new FormData();
  formData.append('file', file);
  const response = await api.post<NotebookAttachment>(
    `/notebook/entries/${entryId}/attachments`,
    formData,
    { headers: { 'Content-Type': 'multipart/form-data' } },
  );
  return response.data;
};

// Content of an attachment for the preview. The URL is a Supabase
// Storage signed URL (another domain), so it goes without the `api` client: neither cookies nor
// the CSRF header must go there.
export const fetchAttachmentContent = async (signedUrl: string): Promise<Blob> => {
  const response = await axios.get<Blob>(signedUrl, { responseType: 'blob', withCredentials: false });
  return response.data;
};

export const deleteNotebookAttachment = async (
  entryId: string,
  attachmentId: string,
): Promise<void> => {
  await api.delete(`/notebook/entries/${entryId}/attachments/${attachmentId}`);
};

export const getScheduleLink = async (areaId: string): Promise<ScheduleLinkResult> => {
  const response = await api.get<ScheduleLinkResult>('/notebook/schedule-links', {
    params: { areaId },
  });
  return response.data;
};

export const upsertScheduleLink = async (
  areaId: string,
  scheduleSubject: string,
): Promise<ScheduleLinkResult> => {
  const response = await api.post<{ scheduleSubject: string }>(
    '/notebook/schedule-links',
    { areaId, scheduleSubject },
  );
  return response.data;
};

export const removeScheduleLink = async (areaId: string): Promise<void> => {
  await api.delete(`/notebook/schedule-links/${areaId}`);
};

export const detectClassNow = async (areaId: string): Promise<DetectClassResult> => {
  const response = await api.get<DetectClassResult>('/notebook/detect-class', {
    params: { areaId },
  });
  return response.data;
};

export const searchNotebook = async (query: string): Promise<NotebookSearchResult[]> => {
  const response = await api.get<NotebookSearchResult[]>('/notebook/search', {
    params: { q: query },
  });
  return response.data;
};
