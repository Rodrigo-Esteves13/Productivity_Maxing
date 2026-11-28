import api from './client';

// Mirrors NotebookSocialHubService in the backend: what you share with each
// friend (both ways) and the list of your shared notes.
export type HubShareRole = 'VIEWER' | 'EDITOR' | 'CO_OWNER';
export type HubGrantStatus = 'NONE' | 'PENDING' | 'APPROVED';

export interface HubSharedWithMe {
  token: string;
  title: string;
  areaName: string;
  areaColor: string | null;
  role: HubShareRole;
  invited: boolean;
  requestId: string | null;
}

export interface HubSharedByMe {
  entryId: string;
  requestId: string;
  title: string;
  areaName: string;
  areaColor: string | null;
  role: HubShareRole;
  pending: boolean;
}

export interface FriendHub {
  friend: {
    userId: string;
    name: string | null;
    avatarUrl: string | null;
    friendshipId: string;
    since: string;
  };
  sharedWithMe: HubSharedWithMe[];
  sharedByMe: HubSharedByMe[];
  // grantId: only exists when the server sends it (cancel request / stop viewing).
  theirNotebook: { status: HubGrantStatus; areaCount: number; grantId?: string | null };
  myNotebook: { status: HubGrantStatus; areaCount: number; grantId: string | null };
  /** ClassGroups where both are. */
  commonClassGroups: { id: string; name: string }[];
}

export interface MyShare {
  entryId: string;
  title: string;
  areaId: string;
  areaName: string;
  areaColor: string | null;
  visibility: 'PUBLIC' | 'AUTHORIZED';
  peopleCount: number;
  pendingRequests: number;
  pendingInvites: number;
  pendingProposals: number;
  createdAt: string;
}

export const getFriendHub = async (userId: string): Promise<FriendHub> =>
  (await api.get<FriendHub>(`/social/friends/${encodeURIComponent(userId)}`)).data;

export const getMyShares = async (): Promise<MyShare[]> =>
  (await api.get<MyShare[]>('/notebook/shares/mine')).data;
