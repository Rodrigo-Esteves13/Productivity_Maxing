import type { PrismaService } from '../prisma/prisma.service';
import { areFriends } from '../social/friendship.util';

export type SharedRole = 'OWNER' | 'CO_OWNER' | 'EDITOR' | 'VIEWER';

/** What a person (or visitor) can do with a share at this moment. */
export type ShareAccess =
  | { state: 'ok'; role: SharedRole }
  | { state: 'login_required' }
  | { state: 'not_requested' }
  | { state: 'pending' }
  | { state: 'invited'; requestId: string }
  | { state: 'denied' };

interface ShareLike {
  id: string;
  visibility: 'PUBLIC' | 'AUTHORIZED';
  createdByUserId: string;
}

/**
 * SINGLE access rule for a share (used by read and edit).
 * - owner: OWNER; PUBLIC link: VIEWER for everyone.
 * - AUTHORIZED: needs a session and an APPROVED request; owner invites
 *   (invitedByOwner) are only valid while they are friends, removing/blocking cuts immediately.
 */
export async function resolveShareAccess(
  prisma: Pick<PrismaService, 'notebookShareAccessRequest' | 'friendship'>,
  share: ShareLike,
  userId: string | null,
): Promise<ShareAccess> {
  if (userId && share.createdByUserId === userId) {
    return { state: 'ok', role: 'OWNER' };
  }
  if (share.visibility !== 'AUTHORIZED') {
    return { state: 'ok', role: 'VIEWER' };
  }
  if (!userId) return { state: 'login_required' };

  const request = await prisma.notebookShareAccessRequest.findUnique({
    where: {
      notebookShareId_requestingUserId: {
        notebookShareId: share.id,
        requestingUserId: userId,
      },
    },
  });
  if (!request) return { state: 'not_requested' };
  if (request.status === 'DENIED') return { state: 'denied' };
  if (request.status === 'PENDING') {
    return request.invitedByOwner
      ? { state: 'invited', requestId: request.id }
      : { state: 'pending' };
  }
  if (
    request.invitedByOwner &&
    !(await areFriends(prisma, share.createdByUserId, userId))
  ) {
    return { state: 'denied' };
  }
  return { state: 'ok', role: request.accessRole };
}
