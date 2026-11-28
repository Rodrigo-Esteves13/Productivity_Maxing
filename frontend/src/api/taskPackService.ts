import type { DateCertainty, Effort } from '../types/models';
import api from './client';
import { notifyDomainChanged } from '../lib/domainEvents';

export interface TaskPackSummary {
  id: string;
  name: string;
  code: string;
  itemCount: number;
  importCount: number;
  createdAt: string;
}

export interface TaskPackPreviewItem {
  id: string;
  title: string;
  date: string;
  weightPercentage: number | null;
  areaName: string;
  /** Fixed official course (same for everyone); null = you pick yours. */
  fixedAreaId: string | null;
  suggestedAreaId: string | null;
  taskType: string;
  effort: Effort | null;
  dateCertainty: DateCertainty;
  /** Day the task opens (cannot be started yet); null = already open. */
  availableFrom: string | null;
  isBlocked: boolean;
  /** Submission before the presentation (`date`); null = a single phase. */
  submissionDate: string | null;
  alreadyHave: boolean;
}

export interface TaskPackPreview {
  name: string;
  ownerName: string;
  items: TaskPackPreviewItem[];
}

export interface ImportItemResult {
  itemId: string;
  ok: boolean;
  error?: string;
}

export interface ImportTaskPackResult {
  created: number;
  failed: number;
  /** Replace mode: your tasks deleted before the import. */
  replaced: number;
  /** Replace mode: tasks with a grade/completed that stayed (linked to the package). */
  kept: number;
  results: ImportItemResult[];
}

export const listTaskPacks = async (): Promise<TaskPackSummary[]> =>
  (await api.get<TaskPackSummary[]>('/task-packs')).data;

export const createTaskPack = async (name: string, taskIds: string[]): Promise<TaskPackSummary> =>
  (await api.post<TaskPackSummary>('/task-packs', { name, taskIds })).data;

export const renameTaskPack = async (id: string, name: string): Promise<TaskPackSummary> =>
  (await api.patch<TaskPackSummary>(`/task-packs/${id}`, { name })).data;

export interface TaskPackItem {
  id: string;
  title: string;
  date: string;
  weightPercentage: number | null;
  areaName: string;
  /** Your task the item came from; null = no longer exists. */
  sourceTaskId: string | null;
}

export type TaskPackItemEdit = Partial<Pick<TaskPackItem, 'title' | 'date' | 'weightPercentage'>>;

export const listTaskPackItems = async (packId: string): Promise<TaskPackItem[]> =>
  (await api.get<TaskPackItem[]>(`/task-packs/${packId}/items`)).data;

export const addTaskPackItems = async (packId: string, taskIds: string[]): Promise<TaskPackItem[]> =>
  (await api.post<TaskPackItem[]>(`/task-packs/${packId}/items`, { taskIds })).data;

// Also changes the source task (if it exists), so notifies the tasks domain.
export const updateTaskPackItem = async (
  packId: string,
  itemId: string,
  edit: TaskPackItemEdit,
): Promise<PackSyncResult> => {
  const response = await api.patch<PackSyncResult>(`/task-packs/${packId}/items/${itemId}`, edit);
  notifyDomainChanged('tasks');
  return response.data;
};

export const removeTaskPackItem = async (packId: string, itemId: string): Promise<TaskPackItem[]> =>
  (await api.delete<TaskPackItem[]>(`/task-packs/${packId}/items/${itemId}`)).data;

export const deleteTaskPack = async (id: string): Promise<void> => {
  await api.delete(`/task-packs/${id}`);
};

export const previewTaskPack = async (code: string): Promise<TaskPackPreview> =>
  (await api.get<TaskPackPreview>(`/task-packs/code/${encodeURIComponent(code)}`)).data;

export const importTaskPack = async (
  code: string,
  items: { itemId: string; areaId?: string }[],
  replaceExisting = false,
): Promise<ImportTaskPackResult> => {
  const response = await api.post<ImportTaskPackResult>(`/task-packs/code/${encodeURIComponent(code)}/import`, {
    items,
    replaceExisting,
  });
  notifyDomainChanged('tasks');
  return response.data;
};

export const packShareUrl = (code: string): string => `${window.location.origin}/packs/${code}`;

/** Fields of an item the owner can update (same for the whole classGroup). */
export interface PackSharedFields {
  title: string;
  date: string;
  weightPercentage: number | null;
  effort: Effort | null;
  dateCertainty: DateCertainty;
  availableFrom: string | null;
  isBlocked: boolean;
  submissionDate: string | null;
}

export interface PackSyncResult {
  updatedItems: number;
  proposalsCreated: number;
}

export interface PackUpdate {
  id: string;
  taskId: string;
  taskTitle: string;
  packName: string;
  ownerName: string;
  changes: Partial<PackSharedFields>;
  current: PackSharedFields;
  createdAt: string;
}

export const publishTaskPack = async (id: string): Promise<PackSyncResult> =>
  (await api.post<PackSyncResult>(`/task-packs/${id}/publish`)).data;

export const listPackUpdates = async (): Promise<PackUpdate[]> =>
  (await api.get<PackUpdate[]>('/task-packs/updates')).data;

export const acceptPackUpdate = async (id: string): Promise<void> => {
  await api.post(`/task-packs/updates/${id}/accept`);
  notifyDomainChanged('tasks');
};

export const rejectPackUpdate = async (id: string): Promise<void> => {
  await api.post(`/task-packs/updates/${id}/reject`);
};
