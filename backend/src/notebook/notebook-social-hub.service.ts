import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NOT_DELETED } from '../prisma/soft-delete';

export type HubShareRole = 'VIEWER' | 'EDITOR' | 'CO_OWNER';
export type HubGrantStatus = 'NONE' | 'PENDING' | 'APPROVED';

/** A note of the friend that you have access to (or that they invited you to). */
export interface HubSharedWithMe {
  token: string;
  title: string;
  areaName: string;
  areaColor: string | null;
  role: HubShareRole;
  /** Invite waiting for your response (requestId to accept/decline). */
  invited: boolean;
  requestId: string | null;
}

/** A note of yours that the friend has access to (or that you invited them to). */
export interface HubSharedByMe {
  entryId: string;
  requestId: string;
  title: string;
  areaName: string;
  areaColor: string | null;
  role: HubShareRole;
  /** true = invite not yet answered by the friend. */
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
  /** You reading their notebook. Declined shows as PENDING (same as outgoing). */
  theirNotebook: {
    status: HubGrantStatus;
    areaCount: number;
    /** Request/access of the viewer (cancel or stop viewing). null if none or declined. */
    grantId: string | null;
  };
  /** Ele a ler o teu caderno. */
  myNotebook: {
    status: HubGrantStatus;
    areaCount: number;
    grantId: string | null;
  };
  /** ClassGroups where both are (links the friend profile to the ClassGroups). */
  commonClassGroups: { id: string; name: string }[];
}

/** A note of yours with a share link, with who sees it and what is waiting for you. */
export interface MyShare {
  entryId: string;
  title: string;
  areaId: string;
  areaName: string;
  areaColor: string | null;
  visibility: 'PUBLIC' | 'AUTHORIZED';
  /** People with approved access. */
  peopleCount: number;
  /** Access requests through the link waiting for your decision. */
  pendingRequests: number;
  /** Your invites still unanswered. */
  pendingInvites: number;
  /** Editor proposals waiting for approval. */
  pendingProposals: number;
  createdAt: string;
}

const MAX_ITEMS = 100;

const ENTRY_SELECT = {
  id: true,
  title: true,
  areaId: true,
  area: { select: { name: true, colorHex: true } },
} as const;

/**
 * Joins Social and note sharing: what you share with each friend (in
 * both directions) and the list of your shared notes. Only counts and
 * metadata that each side could already see elsewhere: never emails, nor
 * content of notes you do not have access to.
 */
@Injectable()
export class NotebookSocialHubService {
  constructor(private readonly prisma: PrismaService) {}

  async friendHub(userId: string, friendId: string): Promise<FriendHub> {
    if (userId === friendId) throw new NotFoundException();
    const friendship = await this.prisma.friendship.findFirst({
      where: {
        status: 'ACCEPTED',
        OR: [
          { requesterId: userId, addresseeId: friendId },
          { requesterId: friendId, addresseeId: userId },
        ],
      },
      select: { id: true, createdAt: true, decidedAt: true },
    });
    // Not a friend (or blocked, which deletes the friendship): 404, same as "does not exist".
    if (!friendship) throw new NotFoundException();

    const [friend, withMe, byMe, theirGrant, myGrant, commonClassGroups] =
      await Promise.all([
        this.prisma.user.findUnique({
          where: { id: friendId },
          select: { id: true, name: true, avatarUrl: true },
        }),
        this.prisma.notebookShareAccessRequest.findMany({
          where: {
            requestingUserId: userId,
            notebookShare: {
              createdByUserId: friendId,
              notebookEntry: NOT_DELETED,
            },
            OR: [
              { status: 'APPROVED' },
              { status: 'PENDING', invitedByOwner: true },
            ],
          },
          orderBy: { createdAt: 'desc' },
          take: MAX_ITEMS,
          select: {
            id: true,
            status: true,
            accessRole: true,
            invitedByOwner: true,
            notebookShare: {
              select: {
                token: true,
                notebookEntry: { select: ENTRY_SELECT },
              },
            },
          },
        }),
        this.prisma.notebookShareAccessRequest.findMany({
          where: {
            requestingUserId: friendId,
            notebookShare: {
              createdByUserId: userId,
              notebookEntry: NOT_DELETED,
            },
            OR: [
              { status: 'APPROVED' },
              { status: 'PENDING', invitedByOwner: true },
            ],
          },
          orderBy: { createdAt: 'desc' },
          take: MAX_ITEMS,
          select: {
            id: true,
            status: true,
            accessRole: true,
            notebookShare: {
              select: { notebookEntry: { select: ENTRY_SELECT } },
            },
          },
        }),
        this.prisma.notebookViewGrant.findUnique({
          where: { ownerId_viewerId: { ownerId: friendId, viewerId: userId } },
          select: { id: true, status: true, areaIds: true },
        }),
        this.prisma.notebookViewGrant.findUnique({
          where: { ownerId_viewerId: { ownerId: userId, viewerId: friendId } },
          select: { id: true, status: true, areaIds: true },
        }),
        this.prisma.classGroup.findMany({
          where: {
            AND: [
              { members: { some: { userId } } },
              { members: { some: { userId: friendId } } },
            ],
          },
          select: { id: true, name: true },
          orderBy: { name: 'asc' },
          take: 20,
        }),
      ]);
    if (!friend) throw new NotFoundException();

    return {
      friend: {
        userId: friend.id,
        name: friend.name,
        avatarUrl: friend.avatarUrl,
        friendshipId: friendship.id,
        since: (friendship.decidedAt ?? friendship.createdAt).toISOString(),
      },
      sharedWithMe: withMe.map((r) => {
        const invited = r.status === 'PENDING';
        const entry = r.notebookShare.notebookEntry;
        return {
          token: r.notebookShare.token,
          title: entry.title,
          areaName: entry.area.name,
          areaColor: entry.area.colorHex,
          role: r.accessRole,
          invited,
          requestId: invited ? r.id : null,
        };
      }),
      sharedByMe: byMe.map((r) => {
        const entry = r.notebookShare.notebookEntry;
        return {
          entryId: entry.id,
          requestId: r.id,
          title: entry.title,
          areaName: entry.area.name,
          areaColor: entry.area.colorHex,
          role: r.accessRole,
          pending: r.status === 'PENDING',
        };
      }),
      theirNotebook: theirGrant
        ? {
            // The requester does not find out they were declined.
            status: theirGrant.status === 'APPROVED' ? 'APPROVED' : 'PENDING',
            areaCount:
              theirGrant.status === 'APPROVED' ? theirGrant.areaIds.length : 0,
            // A declined request shows as PENDING but cannot be removed.
            grantId: theirGrant.status === 'DENIED' ? null : theirGrant.id,
          }
        : { status: 'NONE', areaCount: 0, grantId: null },
      myNotebook:
        myGrant && myGrant.status !== 'DENIED'
          ? {
              status: myGrant.status,
              areaCount:
                myGrant.status === 'APPROVED' ? myGrant.areaIds.length : 0,
              grantId: myGrant.id,
            }
          : { status: 'NONE', areaCount: 0, grantId: null },
      commonClassGroups,
    };
  }

  async myShares(userId: string): Promise<MyShare[]> {
    const shares = await this.prisma.notebookShare.findMany({
      where: { createdByUserId: userId, notebookEntry: NOT_DELETED },
      orderBy: { createdAt: 'desc' },
      take: MAX_ITEMS,
      select: {
        id: true,
        visibility: true,
        createdAt: true,
        notebookEntryId: true,
        notebookEntry: { select: ENTRY_SELECT },
      },
    });
    if (shares.length === 0) return [];

    const shareIds = shares.map((s) => s.id);
    const entryIds = shares.map((s) => s.notebookEntryId);
    const [requests, proposals] = await Promise.all([
      this.prisma.notebookShareAccessRequest.groupBy({
        by: ['notebookShareId', 'status', 'invitedByOwner'],
        where: { notebookShareId: { in: shareIds } },
        _count: { _all: true },
      }),
      this.prisma.notebookChangeProposal.groupBy({
        by: ['notebookEntryId'],
        where: { notebookEntryId: { in: entryIds }, status: 'PENDING' },
        _count: { _all: true },
      }),
    ]);

    const countFor = (
      shareId: string,
      status: string,
      invitedByOwner?: boolean,
    ) =>
      requests
        .filter(
          (r) =>
            r.notebookShareId === shareId &&
            r.status === status &&
            (invitedByOwner === undefined ||
              r.invitedByOwner === invitedByOwner),
        )
        .reduce((sum, r) => sum + r._count._all, 0);
    const proposalsByEntry = new Map(
      proposals.map((p) => [p.notebookEntryId, p._count._all]),
    );

    return shares.map((s) => ({
      entryId: s.notebookEntryId,
      title: s.notebookEntry.title,
      areaId: s.notebookEntry.areaId,
      areaName: s.notebookEntry.area.name,
      areaColor: s.notebookEntry.area.colorHex,
      visibility: s.visibility,
      peopleCount: countFor(s.id, 'APPROVED'),
      pendingRequests: countFor(s.id, 'PENDING', false),
      pendingInvites: countFor(s.id, 'PENDING', true),
      pendingProposals: proposalsByEntry.get(s.notebookEntryId) ?? 0,
      createdAt: s.createdAt.toISOString(),
    }));
  }
}
