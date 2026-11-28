import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from '../push/push.service';
import { areFriends } from '../social/friendship.util';
import type { ShareAccessRoleKind } from './dto/decide-access-request.dto';
import { notebookEntrySharePath } from '../common/app-links.util';
import { MS_PER_DAY } from '../common/time.constants';
import { NOT_DELETED } from '../prisma/soft-delete';

/** Maximum people with access (invites + requests) per note. */
const MAX_PEOPLE_PER_ENTRY = 30;
/** After declining an invite, the owner can only invite again after this long. */
const REINVITE_COOLDOWN_MS = MS_PER_DAY;

// Any "this person cannot be invited" failure gives the same 404, so as
// not to reveal who is (or stopped being) a friend, nor whether they blocked.
const NOT_INVITABLE = 'Friend not found.';

// Stable codes in the invite 409s: the frontend shows the right cause
// instead of treating them all as "public link".
export const INVITE_CONFLICT_CODE = {
  needsAuthorized: 'INVITE_NEEDS_AUTHORIZED',
  noteFull: 'INVITE_NOTE_FULL',
  declinedRecently: 'INVITE_DECLINED_RECENTLY',
} as const;

@Injectable()
export class NotebookInviteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushService,
  ) {}

  /**
   * Owner invites a FRIEND to ONE note with a role. The invitee has to
   * accept (nobody receives access unwillingly). Requires an AUTHORIZED link: on a
   * PUBLIC link roles do not exist. With no share yet, creates it as AUTHORIZED.
   */
  async invite(
    ownerId: string,
    entryId: string,
    friendId: string,
    role: ShareAccessRoleKind,
  ) {
    const entry = await this.prisma.notebookEntry.findFirst({
      where: { id: entryId, userId: ownerId },
      select: { id: true, title: true },
    });
    if (!entry) {
      throw new NotFoundException(
        `Notebook entry not found or you don't have access.`,
      );
    }
    if (
      friendId === ownerId ||
      !(await areFriends(this.prisma, ownerId, friendId))
    ) {
      throw new NotFoundException(NOT_INVITABLE);
    }

    let share = await this.prisma.notebookShare.findUnique({
      where: { notebookEntryId: entryId },
    });
    if (share && share.visibility !== 'AUTHORIZED') {
      throw new ConflictException({
        code: INVITE_CONFLICT_CODE.needsAuthorized,
        message:
          'Switch this share link to "Authorized" before inviting friends with a role.',
      });
    }
    share ??= await this.prisma.notebookShare.create({
      data: {
        notebookEntryId: entryId,
        createdByUserId: ownerId,
        visibility: 'AUTHORIZED',
      },
    });

    const key = {
      notebookShareId_requestingUserId: {
        notebookShareId: share.id,
        requestingUserId: friendId,
      },
    };
    const existing = await this.prisma.notebookShareAccessRequest.findUnique({
      where: key,
    });

    if (!existing) {
      const count = await this.prisma.notebookShareAccessRequest.count({
        where: { notebookShareId: share.id },
      });
      if (count >= MAX_PEOPLE_PER_ENTRY) {
        throw new ConflictException({
          code: INVITE_CONFLICT_CODE.noteFull,
          message: 'This note already has the maximum number of people.',
        });
      }
    }

    // Already has access (requested through the link or accepted before): only changes the role.
    if (existing?.status === 'APPROVED') {
      const updated = await this.prisma.notebookShareAccessRequest.update({
        where: key,
        data: { accessRole: role },
      });
      return { id: updated.id, status: updated.status, accessRole: role };
    }

    // Requested access through the link and it is pending: the owner is deciding now.
    if (existing && !existing.invitedByOwner && existing.status === 'PENDING') {
      const updated = await this.prisma.notebookShareAccessRequest.update({
        where: key,
        data: { status: 'APPROVED', accessRole: role, decidedAt: new Date() },
      });
      return { id: updated.id, status: updated.status, accessRole: role };
    }

    if (existing?.invitedByOwner && existing.status === 'PENDING') {
      const updated = await this.prisma.notebookShareAccessRequest.update({
        where: key,
        data: { accessRole: role },
      });
      return { id: updated.id, status: updated.status, accessRole: role };
    }

    if (
      existing?.invitedByOwner &&
      existing.status === 'DENIED' &&
      existing.decidedAt &&
      Date.now() - existing.decidedAt.getTime() < REINVITE_COOLDOWN_MS
    ) {
      throw new ConflictException({
        code: INVITE_CONFLICT_CODE.declinedRecently,
        message: 'This person declined recently. Try again later.',
      });
    }

    const row = await this.prisma.notebookShareAccessRequest.upsert({
      where: key,
      create: {
        notebookShareId: share.id,
        requestingUserId: friendId,
        status: 'PENDING',
        accessRole: role,
        invitedByOwner: true,
      },
      update: {
        status: 'PENDING',
        accessRole: role,
        invitedByOwner: true,
        decidedAt: null,
      },
    });

    const owner = await this.prisma.user.findUnique({
      where: { id: ownerId },
      select: { name: true, email: true },
    });
    void this.push.notifyUser(friendId, 'shareInvited', {
      name: owner?.name ?? owner?.email?.split('@')[0] ?? '',
      title: entry.title,
      // Tapping the notification opens the invite right away (accept/decline), without
      // having to look for the note in Social.
      url: `/shared/${share.token}`,
    });
    return { id: row.id, status: row.status, accessRole: row.accessRole };
  }

  /** Invitee accepts or declines. Only themselves, only pending invites. */
  async respond(userId: string, requestId: string, accept: boolean) {
    const request = await this.prisma.notebookShareAccessRequest.findFirst({
      where: {
        id: requestId,
        requestingUserId: userId,
        invitedByOwner: true,
        status: 'PENDING',
        notebookShare: { notebookEntry: NOT_DELETED },
      },
      select: {
        id: true,
        notebookShare: {
          select: {
            token: true,
            createdByUserId: true,
            notebookEntryId: true,
            notebookEntry: { select: { title: true } },
          },
        },
      },
    });
    if (!request) throw new NotFoundException('Invitation not found.');

    // They stopped being friends between the invite and the response: the invite dies.
    if (
      accept &&
      !(await areFriends(
        this.prisma,
        request.notebookShare.createdByUserId,
        userId,
      ))
    ) {
      throw new NotFoundException('Invitation not found.');
    }

    const updated = await this.prisma.notebookShareAccessRequest.update({
      where: { id: request.id },
      data: { status: accept ? 'APPROVED' : 'DENIED', decidedAt: new Date() },
    });
    // Only notifies the owner on accept (a decline does not ping, avoids awkwardness).
    if (accept) {
      const me = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { name: true, email: true },
      });
      void this.push.notifyUser(
        request.notebookShare.createdByUserId,
        'shareInviteAccepted',
        {
          name: me?.name ?? me?.email?.split('@')[0] ?? '',
          title: request.notebookShare.notebookEntry.title,
          url: notebookEntrySharePath(request.notebookShare.notebookEntryId),
        },
      );
    }
    return {
      id: updated.id,
      status: updated.status,
      token: accept ? request.notebookShare.token : null,
    };
  }

  /** Owner removes access (or cancels an invite) for a person on this note. */
  async removeAccess(ownerId: string, entryId: string, requestId: string) {
    const result = await this.prisma.notebookShareAccessRequest.deleteMany({
      where: {
        id: requestId,
        notebookShare: {
          notebookEntryId: entryId,
          createdByUserId: ownerId,
        },
      },
    });
    if (result.count === 0) {
      throw new NotFoundException('Access not found.');
    }
    return { removed: true as const };
  }
}
