import api from './client';
import type { AdminBlockedPadSource, AdminPadRow, PadView } from '../types/models';

export const getPad = async (slug: string): Promise<PadView> =>
  (await api.get<PadView>(`/pads/${encodeURIComponent(slug)}`)).data;

// 409 when someone saved after baseVersion: the body carries `current`.
export const savePad = async (slug: string, content: string, baseVersion: number): Promise<PadView> =>
  (await api.put<PadView>(`/pads/${encodeURIComponent(slug)}`, { content, baseVersion })).data;

// Lock/unlock (needs an account): everyone reads, only whoever locked it edits.
export const lockPad = async (slug: string): Promise<PadView> =>
  (await api.post<PadView>(`/pads/${encodeURIComponent(slug)}/lock`)).data;

export const unlockPad = async (slug: string): Promise<PadView> =>
  (await api.delete<PadView>(`/pads/${encodeURIComponent(slug)}/lock`)).data;

// Items per page of the moderation listings (pads.constants.ts).
export const ADMIN_PADS_PAGE_SIZE = 20;

export interface AdminPageQuery {
  skip: number;
  take: number;
}

// Moderation (admin): all pads (search by name) and deleting a pad.
export const getAdminPads = async (
  query: AdminPageQuery & { q?: string },
  signal?: AbortSignal,
): Promise<{ total: number; items: AdminPadRow[] }> =>
  (await api.get<{ total: number; items: AdminPadRow[] }>('/pads/admin/recent', { params: query, signal })).data;

// All blocked origins.
export const getBlockedPadSources = async (
  query: AdminPageQuery,
  signal?: AbortSignal,
): Promise<{ total: number; items: AdminBlockedPadSource[] }> =>
  (
    await api.get<{ total: number; items: AdminBlockedPadSource[] }>('/pads/admin/blocked-sources', {
      params: query,
      signal,
    })
  ).data;

export const deletePadAsAdmin = async (slug: string): Promise<void> => {
  await api.delete(`/pads/${encodeURIComponent(slug)}`);
};

// Prevents (or allows again) an origin without an account from saving pads.
export const blockPadSource = async (ipHash: string): Promise<void> => {
  await api.post('/pads/admin/blocked-sources', { ipHash });
};

export const unblockPadSource = async (ipHash: string): Promise<void> => {
  await api.delete(`/pads/admin/blocked-sources/${encodeURIComponent(ipHash)}`);
};
