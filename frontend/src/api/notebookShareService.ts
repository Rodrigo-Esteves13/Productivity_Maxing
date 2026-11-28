// src/api/notebookShareService.ts
// Class sharing: link, access requests, proposals, invites.
import axios from 'axios';
import api from './client';
import type {
  NotebookShareVisibility,
  ChangeProposal,
  ShareAccessRequest,
  ShareVisits,
  ShareAccessRequestStatus,
  ShareAccessRole,
  SharedEntryResult,
} from '../types/models';
import { API_BASE_URL } from './apiBaseUrl';

// - Sharing (public read-only link) --------------------------------

export interface ShareStatus {
  shared: boolean;
  token: string | null;
  visibility: NotebookShareVisibility;
}

export const getShareStatus = async (entryId: string): Promise<ShareStatus> => {
  const response = await api.get<ShareStatus>(`/notebook/entries/${entryId}/share`);
  return response.data;
};

export const getShareVisits = async (entryId: string): Promise<ShareVisits> => {
  const response = await api.get<ShareVisits>(`/notebook/entries/${entryId}/share/visits`);
  return response.data;
};

export const createShare = async (entryId: string): Promise<ShareStatus> => {
  const response = await api.post<ShareStatus>(`/notebook/entries/${entryId}/share`);
  return response.data;
};

export const revokeShare = async (entryId: string): Promise<ShareStatus> => {
  const response = await api.delete<ShareStatus>(`/notebook/entries/${entryId}/share`);
  return response.data;
};

// Toggle PUBLIC <-> AUTHORIZED: only available after a share already
// exists (createShare above), does not recreate/change the token.
export const updateShareVisibility = async (
  entryId: string,
  visibility: NotebookShareVisibility,
): Promise<ShareStatus> => {
  const response = await api.patch<ShareStatus>(
    `/notebook/entries/${entryId}/share/visibility`,
    { visibility },
  );
  return response.data;
};

// Owner side: who requested access to this entry (AUTHORIZED share).
export const getShareAccessRequests = async (
  entryId: string,
): Promise<ShareAccessRequest[]> => {
  const response = await api.get<ShareAccessRequest[]>(
    `/notebook/entries/${entryId}/share/requests`,
  );
  return response.data;
};

export const decideShareAccessRequest = async (
  entryId: string,
  requestId: string,
  decision: 'APPROVED' | 'DENIED',
  role?: ShareAccessRole,
): Promise<{ id: string; status: ShareAccessRequestStatus; accessRole: ShareAccessRole }> => {
  const response = await api.patch<{ id: string; status: ShareAccessRequestStatus; accessRole: ShareAccessRole }>(
    `/notebook/entries/${entryId}/share/requests/${requestId}`,
    { decision, role },
  );
  return response.data;
};

export const getChangeProposals = async (entryId: string): Promise<ChangeProposal[]> => {
  const response = await api.get<ChangeProposal[]>(`/notebook/entries/${entryId}/share/proposals`);
  return response.data;
};

export const decideChangeProposal = async (
  entryId: string,
  proposalId: string,
  decision: 'APPROVED' | 'REJECTED',
): Promise<{ id: string; status: 'APPROVED' | 'REJECTED' }> => {
  const response = await api.patch<{ id: string; status: 'APPROVED' | 'REJECTED' }>(
    `/notebook/entries/${entryId}/share/proposals/${proposalId}`,
    { decision },
  );
  return response.data;
};

// CO_OWNER aplica logo; EDITOR cria/substitui a sua proposta pendente.
export const editSharedEntry = async (
  token: string,
  payload: { title?: string; textContent?: string; note?: string; baseUpdatedAt?: string },
): Promise<{ applied: boolean; proposalId?: string }> => {
  const response = await api.post<{ applied: boolean; proposalId?: string }>(
    `/notebook/shared/${token}/edit`,
    payload,
  );
  return response.data;
};

// Without `api` (which injects by default the Authorization/CSRF of an authenticated
// session): most people who open a shared link have no session
// in this app, and a PUBLIC share does not even require one. A
// separate axios client, but with `withCredentials: true`: contrary to what
// this comment said before AUTHORIZED shares existed, the
// cookies MUST go: that is how the backend (OptionalJwtAuthGuard, see
// NotebookShareController) recognizes an already authenticated person and decides
// between login_required/not_requested/pending/denied/ok. Without any
// session, the cookies simply have nothing to send: it still
// works normally for a PUBLIC share.
export const getSharedNotebookEntry = async (token: string): Promise<SharedEntryResult> => {
  const baseURL = API_BASE_URL;
  const response = await axios.get<SharedEntryResult>(`${baseURL}/notebook/shared/${token}`, {
    withCredentials: true,
  });
  return response.data;
};

// Called by the OUTSIDE person, already authenticated (see Login.tsx: the redirect
// after login returns to this page). Uses `api`, not the raw axios
// above: this MUTATES state (creates/updates a request) and really needs the
// CSRF token; see SharedNotebookEntry.tsx, which calls fetchCsrfToken()
// before this if there is no token in memory yet.
export const requestShareAccess = async (
  token: string,
): Promise<{ status: ShareAccessRequestStatus }> => {
  const response = await api.post<{ status: ShareAccessRequestStatus }>(
    `/notebook/shared/${token}/request-access`,
  );
  return response.data;
};

export type SharedWithMeStatus = 'APPROVED' | 'PENDING' | 'DENIED' | 'PUBLIC';
export type SharedWithMeRole = 'VIEWER' | 'EDITOR' | 'CO_OWNER';

export interface SharedWithMeItem {
  token: string;
  status: SharedWithMeStatus;
  role: SharedWithMeRole;
  // Owner invite waiting for your reply.
  invited: boolean;
  requestId: string | null;
  title: string | null;
  areaName: string | null;
  areaColor: string | null;
  ownerName: string | null;
  lastActivityAt: string;
}

// Classes other people shared with me (my requests + public links
// I opened with a session). Title/owner are only filled with approved access.
export const getSharedWithMe = async (): Promise<SharedWithMeItem[]> => {
  const response = await api.get<SharedWithMeItem[]>('/notebook/shared/with-me');
  return response.data;
};

// - Friend invites to ONE note -------------------------------------

export const inviteFriendToEntry = async (
  entryId: string,
  friendId: string,
  role: ShareAccessRole,
): Promise<{ id: string; status: ShareAccessRequestStatus; accessRole: ShareAccessRole }> => {
  const response = await api.post<{ id: string; status: ShareAccessRequestStatus; accessRole: ShareAccessRole }>(
    `/notebook/entries/${entryId}/share/invite`,
    { friendId, role },
  );
  return response.data;
};

/** Owner: removes a person's access (or cancels a pending invite). */
export const removeShareAccess = async (entryId: string, requestId: string): Promise<void> => {
  await api.delete(`/notebook/entries/${entryId}/share/access/${requestId}`);
};

/** Invitee: accepts or declines. `token` is filled when accepting. */
export const respondToInvitation = async (
  requestId: string,
  accept: boolean,
): Promise<{ id: string; status: ShareAccessRequestStatus; token: string | null }> => {
  const response = await api.post<{ id: string; status: ShareAccessRequestStatus; token: string | null }>(
    `/notebook/invitations/${requestId}/respond`,
    { accept },
  );
  return response.data;
};
