import api from './client';

export interface PublicPerson {
  userId: string;
  name: string | null;
  avatarUrl: string | null;
}

export interface FriendEntry extends PublicPerson {
  friendshipId: string;
  since: string;
}

export interface RequestEntry extends PublicPerson {
  friendshipId: string;
  createdAt: string;
}

export interface SocialOverview {
  friendCode: string;
  // Whoever knows your email can send you a request (without a code).
  allowEmailFriendRequests: boolean;
  friends: FriendEntry[];
  incoming: RequestEntry[];
  outgoing: RequestEntry[];
  blocked: PublicPerson[];
  codeChangeRequest: CodeChangeRequest | null;
}

export interface CodeChangeRequest {
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  adminNote: string | null;
  createdAt: string;
}

export type SendRequestResult = { status: 'PENDING' | 'ACCEPTED' };

export const getSocialOverview = async (): Promise<SocialOverview> =>
  (await api.get<SocialOverview>('/social')).data;

// Counts only, for the number next to Social in the navbar.
export interface SocialPendingCounts {
  friendRequests: number;
  noteInvitations: number;
  notesRequests: number;
  total: number;
}

export const getSocialPending = async (): Promise<SocialPendingCounts> =>
  (await api.get<SocialPendingCounts>('/social/pending')).data;

// The code does not change by itself: ask the admin, with a reason.
export const requestFriendCodeChange = async (reason: string): Promise<CodeChangeRequest> =>
  (await api.post<CodeChangeRequest>('/social/friend-code/change-request', { reason })).data;

// Admin
export interface FriendCodeRequestRow {
  id: string;
  reason: string;
  createdAt: string;
  user: { id: string; name: string | null; email: string };
}

// Equal to the take of FriendCodeRequestsService.listPending in the backend (E-14).
export const FRIEND_CODE_QUEUE_LIMIT = 200;

export const getFriendCodeRequests = async (): Promise<FriendCodeRequestRow[]> =>
  (await api.get<FriendCodeRequestRow[]>('/friend-code-requests')).data;

export const decideFriendCodeRequest = async (id: string, approve: boolean, note?: string): Promise<void> => {
  await api.post(`/friend-code-requests/${id}/decision`, { approve, note: note || undefined });
};

export const sendFriendRequest = async (friendCode: string): Promise<SendRequestResult> =>
  (await api.post<SendRequestResult>('/social/requests', { friendCode })).data;

/**
 * Request to whoever has this email. The response is always the same, whether the
 * account exists or not (does not reveal who has an account).
 */
export const sendEmailFriendRequest = async (email: string): Promise<void> => {
  await api.post('/social/requests/email', { email });
};

export const setAllowEmailFriendRequests = async (allow: boolean): Promise<void> => {
  await api.patch('/social/settings', { allowEmailFriendRequests: allow });
};

// Signed friendship link: valid 7 days, whoever opens and accepts it becomes
// a friend right away. Without a signature (or expired) it counts as a normal request.
export interface FriendLink {
  code: string;
  expires: number;
  token: string;
}

export type FriendLinkStatus = 'NONE' | 'FRIEND' | 'REQUESTED' | 'INCOMING' | 'SELF';

export interface FriendLinkPreview {
  person: { id: string; name: string | null; avatarUrl: string | null };
  status: FriendLinkStatus;
  instant: boolean;
}

export interface FriendLinkParams {
  friendCode: string;
  expires?: number;
  token?: string;
}

export const createFriendLink = async (): Promise<FriendLink> =>
  (await api.get<FriendLink>('/social/friend-link')).data;

export const previewFriendLink = async (params: FriendLinkParams): Promise<FriendLinkPreview> =>
  (await api.get<FriendLinkPreview>('/social/friend-link/preview', { params })).data;

export const acceptFriendLink = async (params: FriendLinkParams): Promise<SendRequestResult> =>
  (await api.post<SendRequestResult>('/social/friend-link/accept', params)).data;

/** Request without a code to someone in the same classGroup. */
export const sendClassmateFriendRequest = async (classGroupId: string, userId: string): Promise<SendRequestResult> =>
  (await api.post<SendRequestResult>('/social/requests/classmate', { classGroupId, userId })).data;

export const acceptFriendRequest = async (friendshipId: string): Promise<void> => {
  await api.post(`/social/requests/${friendshipId}/accept`);
};

/** Decline, cancel a sent request or remove a friend. */
export const removeFriendship = async (friendshipId: string): Promise<void> => {
  await api.delete(`/social/friendships/${friendshipId}`);
};

export const blockUser = async (userId: string): Promise<void> => {
  await api.post('/social/blocks', { userId });
};

export const unblockUser = async (userId: string): Promise<void> => {
  await api.delete(`/social/blocks/${userId}`);
};
