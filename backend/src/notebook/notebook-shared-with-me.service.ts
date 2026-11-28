import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NOT_DELETED } from '../prisma/soft-delete';

export type SharedWithMeStatus = 'APPROVED' | 'PENDING' | 'DENIED' | 'PUBLIC';
export type SharedWithMeRole = 'VIEWER' | 'EDITOR' | 'CO_OWNER';

export interface SharedWithMeItem {
  token: string;
  status: SharedWithMeStatus;
  role: SharedWithMeRole;
  /** Invite from the owner waiting for your response (accept/decline). */
  invited: boolean;
  /** Invite id, only when `invited`. */
  requestId: string | null;
  /** null while access is not approved: content/metadata is not revealed. */
  title: string | null;
  areaName: string | null;
  areaColor: string | null;
  ownerName: string | null;
  lastActivityAt: string;
}

const MAX_ITEMS = 100;

@Injectable()
export class NotebookSharedWithMeService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Classes that OTHER people shared with me: my access requests
   * (any status) + public shares I opened with a session. Never includes
   * my own shares. Metadata (title, course, owner) is only returned
   * when access is approved or public. A pending/declined request
   * shows only the status, so the list is not a shortcut to see what the
   * owner did not approve.
   */
  async list(userId: string): Promise<SharedWithMeItem[]> {
    const shareSelect = {
      token: true,
      visibility: true,
      createdByUserId: true,
      createdBy: { select: { name: true } },
      notebookEntry: {
        select: {
          title: true,
          area: { select: { name: true, colorHex: true } },
        },
      },
    } as const;

    const [requests, visits] = await Promise.all([
      this.prisma.notebookShareAccessRequest.findMany({
        where: {
          requestingUserId: userId,
          notebookShare: {
            createdByUserId: { not: userId },
            notebookEntry: NOT_DELETED,
          },
        },
        orderBy: { createdAt: 'desc' },
        take: MAX_ITEMS,
        select: {
          id: true,
          status: true,
          accessRole: true,
          invitedByOwner: true,
          createdAt: true,
          decidedAt: true,
          notebookShare: { select: shareSelect },
        },
      }),
      this.prisma.shareVisit.findMany({
        where: {
          viewerUserId: userId,
          notebookShare: {
            visibility: 'PUBLIC',
            createdByUserId: { not: userId },
            notebookEntry: NOT_DELETED,
          },
        },
        orderBy: { lastVisitAt: 'desc' },
        take: MAX_ITEMS,
        select: {
          lastVisitAt: true,
          notebookShare: { select: shareSelect },
        },
      }),
    ]);

    const items = new Map<string, SharedWithMeItem>();

    for (const r of requests) {
      const share = r.notebookShare;
      // Pending invite: the owner chose to show you the note, so you already
      // see title/owner to decide. A pending request of yours stays hidden.
      const invited = r.invitedByOwner === true && r.status === 'PENDING';
      const visible = r.status === 'APPROVED' || invited;
      items.set(share.token, {
        token: share.token,
        status: r.status,
        role: r.accessRole,
        invited,
        requestId: invited ? r.id : null,
        title: visible ? share.notebookEntry.title : null,
        areaName: visible ? share.notebookEntry.area.name : null,
        areaColor: visible ? share.notebookEntry.area.colorHex : null,
        ownerName: visible ? share.createdBy.name : null,
        lastActivityAt: (r.decidedAt ?? r.createdAt).toISOString(),
      });
    }

    for (const v of visits) {
      const share = v.notebookShare;
      if (items.has(share.token)) continue;
      items.set(share.token, {
        token: share.token,
        status: 'PUBLIC',
        role: 'VIEWER',
        invited: false,
        requestId: null,
        title: share.notebookEntry.title,
        areaName: share.notebookEntry.area.name,
        areaColor: share.notebookEntry.area.colorHex,
        ownerName: share.createdBy.name,
        lastActivityAt: v.lastVisitAt.toISOString(),
      });
    }

    return [...items.values()]
      .sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt))
      .slice(0, MAX_ITEMS);
  }
}
