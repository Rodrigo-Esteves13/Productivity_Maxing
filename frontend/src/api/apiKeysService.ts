// src/api/apiKeysService.ts
import api from './client';
import type { ApiKeySummary, ApiKeyScope } from '../types/models';

// API KEYS (Developer page)
export const getApiKeys = async (): Promise<ApiKeySummary[]> => {
  const response = await api.get<ApiKeySummary[]>('/auth/api-keys');
  return response.data;
};

// The response carries the raw key in text: it is the ONLY time it exists in
// plain text, the backend only stores the hash. Show it once to the user and
// then forget it.
// scope defaults to 'TASKS' - the backend refuses an 'ADMIN' request from
// anyone whose own Role isn't already ADMIN (see AuthService.generateApiKey),
// this is just what gets sent, not what's actually granted.
export const createApiKey = async (
  name: string,
  scope: ApiKeyScope = 'TASKS',
): Promise<{ apiKey: string }> => {
  const response = await api.post<{ apiKey: string }>('/auth/api-keys', { name, scope });
  return response.data;
};

export const renameApiKey = async (id: string, name: string): Promise<void> => {
  await api.patch(`/auth/api-keys/${encodeURIComponent(id)}`, { name });
};

export const revokeApiKey = async (id: string): Promise<void> => {
  await api.delete(`/auth/api-keys/${id}`);
};
