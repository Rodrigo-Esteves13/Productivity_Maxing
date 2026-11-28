// src/api/prioritiesAdminService.ts
import api from './client';
import type { AdminPriority } from '../types/models';

// ADMIN endpoints (all require the ADMIN role in the backend, see
// priorities.controller.ts). No "key" in the payload: the backend generates it
// on its own from the label (see priorities.service.ts), the same pattern
// taskTypesAdminService.ts already uses for TaskType.

export interface PriorityFormPayload {
  label: string;
  colorHex?: string;
  order?: number;
  isActive?: boolean;
}

export const getAdminPriorities = async (): Promise<AdminPriority[]> => {
  const response = await api.get<AdminPriority[]>('/admin/priorities');
  return response.data;
};

export const createAdminPriority = async (
  data: PriorityFormPayload,
): Promise<AdminPriority> => {
  const response = await api.post<AdminPriority>('/admin/priorities', data);
  return response.data;
};

export const updateAdminPriority = async (
  id: string,
  data: Partial<PriorityFormPayload>,
): Promise<AdminPriority> => {
  const response = await api.patch<AdminPriority>(`/admin/priorities/${id}`, data);
  return response.data;
};

// Soft delete in the backend (isActive: false), never really deletes.
export const deactivateAdminPriority = async (id: string): Promise<AdminPriority> => {
  const response = await api.delete<AdminPriority>(`/admin/priorities/${id}`);
  return response.data;
};
