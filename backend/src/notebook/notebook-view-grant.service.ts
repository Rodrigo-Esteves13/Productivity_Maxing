import { pushDisplayName } from '../common/display-name.util';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from '../push/push.service';
import { SocialService } from '../social/social.service';
import { NotebookService, type SharedEntryResult } from './notebook.service';
import { SOCIAL_REQUESTS_PATH } from '../common/app-links.util';
import type { CursorPaginationDto } from '../common/dto/cursor-pagination.dto';
import { paginate } from '../common/pagination.util';

export interface OwnerAreaOption {
  areaId: string;
  name: string;
  colorHex: string | null;
  entryCount: number;
}

export interface IncomingGrant {
  grantId: string;
  viewerId: string;
  viewerName: string | null;
  viewerAvatarUrl: string | null;
  status: 'PENDING' | 'APPROVED';
  areaIds: string[];
  createdAt: string;
}

export interface IncomingGrantsView {
  /** Courses with MY notes that I can grant read access to (for the selector). */
  areas: OwnerAreaOption[];
  grants: IncomingGrant[];
}

export interface OutgoingGrant {
  grantId: string;
  ownerId: string;
  ownerName: string | null;
  /** DENIED shows as PENDING: the requester does not find out they were declined. */
  status: 'PENDING' | 'APPROVED';
  areaCount: number;
}

export interface FriendNoteListItem {
  id: string;
  title: string;
  entryType: string;
  classNumber: number | null;
  date: string;
  areaId: string;
  areaName: string;
  areaColor: string | null;
}

export interface FriendNoteArea {
  areaId: string;
  areaName: string;
}

export interface FriendNotesList {
  ownerName: string | null;
  entries: FriendNoteListItem[];
  /** Only in paginated mode: cursor of the next page (null on the last one). */
  nextCursor?: string | null;
  /** Only in paginated mode: total readable notes, across all pages. */
  total?: number;
  /** Only in paginated mode: courses with readable notes, across all pages. */
  areas?: FriendNoteArea[];
}

const MAX_LIST = 300;

@Injectable()
export class NotebookViewGrantService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly social: SocialService,
    private readonly notebook: NotebookService,
    private readonly push: PushService,
  ) {}

  /** Request to read the notes of a friend. Only between friends; idempotent. */
  async request(
    viewerId: string,
    ownerId: string,
  ): Promise<{ status: 'PENDING' | 'APPROVED' }> {
    if (
      viewerId === ownerId ||
      !(await this.social.areFriends(viewerId, ownerId))
    ) {
      throw new NotFoundException();
    }
    const existing = await this.prisma.notebookViewGrant.findUnique({
      where: { ownerId_viewerId: { ownerId, viewerId } },
    });
    if (existing) {
      // DENIED does not change nor notify again (no spam, without revealing the refusal).
      return {
        status: existing.status === 'APPROVED' ? 'APPROVED' : 'PENDING',
      };
    }
    await this.prisma.notebookViewGrant.create({ data: { ownerId, viewerId } });
    const viewer = await this.prisma.user.findUnique({
      where: { id: viewerId },
      select: { name: true, email: true },
    });
    // Cancelling and requesting again does not ping again on the same day.
    void this.push.notifyUserOnce(
      ownerId,
      'notesRequested',
      { name: pushDisplayName(viewer), url: SOCIAL_REQUESTS_PATH },
      `notesRequested:${ownerId}:${viewerId}`,
    );
    return { status: 'PENDING' };
  }

  private async ownerAreas(ownerId: string): Promise<OwnerAreaOption[]> {
    const groups = await this.prisma.notebookEntry.groupBy({
      by: ['areaId'],
      where: { userId: ownerId, privateFromFriends: false },
      _count: { _all: true },
    });
    if (groups.length === 0) return [];
    const areas = await this.prisma.area.findMany({
      where: { id: { in: groups.map((g) => g.areaId) } },
      select: { id: true, name: true, colorHex: true },
    });
    const counts = new Map(groups.map((g) => [g.areaId, g._count._all]));
    return areas
      .map((a) => ({
        areaId: a.id,
        name: a.name,
        colorHex: a.colorHex,
        entryCount: counts.get(a.id) ?? 0,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async incoming(ownerId: string): Promise<IncomingGrantsView> {
    const [areas, rows] = await Promise.all([
      this.ownerAreas(ownerId),
      this.prisma.notebookViewGrant.findMany({
        where: { ownerId, status: { in: ['PENDING', 'APPROVED'] } },
        orderBy: { createdAt: 'desc' },
        take: 200,
        include: { viewer: { select: { name: true, avatarUrl: true } } },
      }),
    ]);
    return {
      areas,
      grants: rows.map((r) => ({
        grantId: r.id,
        viewerId: r.viewerId,
        viewerName: r.viewer.name,
        viewerAvatarUrl: r.viewer.avatarUrl,
        status: r.status === 'APPROVED' ? 'APPROVED' : 'PENDING',
        areaIds: r.areaIds,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }

  /** Chosen courses must be MINE (with notes): never trust the client ids. */
  private async validateAreas(
    ownerId: string,
    areaIds: string[],
  ): Promise<string[]> {
    const allowed = new Set(
      (await this.ownerAreas(ownerId)).map((a) => a.areaId),
    );
    if (areaIds.length === 0 || areaIds.some((id) => !allowed.has(id))) {
      throw new BadRequestException('Choose at least one of your subjects.');
    }
    return [...new Set(areaIds)];
  }

  async decide(
    ownerId: string,
    grantId: string,
    approve: boolean,
    areaIds: string[] | undefined,
  ): Promise<void> {
    const grant = await this.prisma.notebookViewGrant.findFirst({
      where: { id: grantId, ownerId },
    });
    if (!grant) throw new NotFoundException();
    if (!approve) {
      await this.prisma.notebookViewGrant.update({
        where: { id: grantId },
        data: { status: 'DENIED', areaIds: [], decidedAt: new Date() },
      });
      return;
    }
    const valid = await this.validateAreas(ownerId, areaIds ?? []);
    await this.prisma.notebookViewGrant.update({
      where: { id: grantId },
      data: { status: 'APPROVED', areaIds: valid, decidedAt: new Date() },
    });
    if (grant.status !== 'APPROVED') {
      const owner = await this.prisma.user.findUnique({
        where: { id: ownerId },
        select: { name: true, email: true },
      });
      void this.push.notifyUser(grant.viewerId, 'notesGranted', {
        name: pushDisplayName(owner),
        url: `/social/notes/${ownerId}`,
      });
    }
  }

  /** The owner changes the courses of someone who already has access. */
  async updateAreas(
    ownerId: string,
    grantId: string,
    areaIds: string[],
  ): Promise<void> {
    const valid = await this.validateAreas(ownerId, areaIds);
    const res = await this.prisma.notebookViewGrant.updateMany({
      where: { id: grantId, ownerId, status: 'APPROVED' },
      data: { areaIds: valid },
    });
    if (res.count === 0) throw new NotFoundException();
  }

  /**
   * Owner revokes/deletes, or the requester cancels/withdraws. The requester can NOT
   * delete a refusal: otherwise they could delete it and request again (and notify the
   * owner) in a loop, bypassing the "declined does not ping again" rule.
   */
  async remove(userId: string, grantId: string): Promise<void> {
    const res = await this.prisma.notebookViewGrant.deleteMany({
      where: {
        id: grantId,
        OR: [
          { ownerId: userId },
          { viewerId: userId, status: { not: 'DENIED' } },
        ],
      },
    });
    if (res.count === 0) throw new NotFoundException();
  }

  async outgoing(viewerId: string): Promise<OutgoingGrant[]> {
    const rows = await this.prisma.notebookViewGrant.findMany({
      where: { viewerId },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { owner: { select: { name: true } } },
    });
    return rows.map((r) => ({
      grantId: r.id,
      ownerId: r.ownerId,
      ownerName: r.owner.name,
      status: r.status === 'APPROVED' ? 'APPROVED' : 'PENDING',
      areaCount: r.status === 'APPROVED' ? r.areaIds.length : 0,
    }));
  }

  /**
   * Central check, redone on EVERY read: grant approved AND still
   * friends (removing/blocking cuts access immediately). Returns the allowed
   * courses; any failure = the same 404, so nothing is revealed.
   */
  private async allowedAreas(
    viewerId: string,
    ownerId: string,
  ): Promise<string[]> {
    const grant = await this.prisma.notebookViewGrant.findUnique({
      where: { ownerId_viewerId: { ownerId, viewerId } },
    });
    if (
      !grant ||
      grant.status !== 'APPROVED' ||
      grant.areaIds.length === 0 ||
      !(await this.social.areFriends(viewerId, ownerId))
    ) {
      throw new NotFoundException();
    }
    return grant.areaIds;
  }

  /**
   * Without cursor or paginated=true returns the usual response (the MAX_LIST
   * most recent, or `limit`). Paginated adds nextCursor, total and courses.
   * The grant is checked on every page, and the cursor is only valid within
   * the same where (it only positions, never widens access).
   */
  async listFor(
    viewerId: string,
    ownerId: string,
    query: CursorPaginationDto = {},
  ): Promise<FriendNotesList> {
    const areaIds = await this.allowedAreas(viewerId, ownerId);
    const where = {
      userId: ownerId,
      areaId: { in: areaIds },
      privateFromFriends: false,
    };
    const find = (args: {
      take: number;
      skip?: number;
      cursor?: { id: string };
    }) =>
      this.prisma.notebookEntry.findMany({
        where,
        // id at the end: stable tiebreaker required by the cursor.
        orderBy: [{ date: 'desc' }, { id: 'asc' }],
        ...args,
        select: {
          id: true,
          title: true,
          entryType: true,
          classNumber: true,
          date: true,
          areaId: true,
          area: { select: { name: true, colorHex: true } },
        },
      });
    const owner = await this.prisma.user.findUnique({
      where: { id: ownerId },
      select: { name: true },
    });
    const toItem = (
      e: Awaited<ReturnType<typeof find>>[number],
    ): FriendNoteListItem => ({
      id: e.id,
      title: e.title,
      entryType: e.entryType,
      classNumber: e.classNumber,
      date: e.date.toISOString(),
      areaId: e.areaId,
      areaName: e.area.name,
      areaColor: e.area.colorHex,
    });
    const ownerName = owner?.name ?? null;

    if (!query.cursor && !query.paginated) {
      const rows = await find({ take: query.limit ?? MAX_LIST });
      return { ownerName, entries: rows.map(toItem) };
    }

    const page = await paginate(
      find,
      query,
      async (id) =>
        (await this.prisma.notebookEntry.findFirst({
          where: { ...where, id },
          select: { id: true },
        })) !== null,
    );
    const groups = await this.prisma.notebookEntry.groupBy({
      by: ['areaId'],
      where,
      _count: { _all: true },
    });
    const areas = await this.prisma.area.findMany({
      where: { id: { in: groups.map((g) => g.areaId) } },
      select: { id: true, name: true },
    });
    return {
      ownerName,
      entries: page.items.map(toItem),
      nextCursor: page.nextCursor,
      total: groups.reduce((sum, g) => sum + g._count._all, 0),
      areas: areas
        .map((a) => ({ areaId: a.id, areaName: a.name }))
        .sort((a, b) => a.areaName.localeCompare(b.areaName)),
    };
  }

  async getEntryFor(
    viewerId: string,
    ownerId: string,
    entryId: string,
  ): Promise<SharedEntryResult> {
    const areaIds = await this.allowedAreas(viewerId, ownerId);
    const entry = await this.prisma.notebookEntry.findFirst({
      // Private entry = 404, same as one that does not exist (no enumeration).
      where: {
        id: entryId,
        userId: ownerId,
        areaId: { in: areaIds },
        privateFromFriends: false,
      },
      include: {
        area: { select: { name: true, colorHex: true } },
        photos: { orderBy: { position: 'asc' } },
        attachments: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!entry) throw new NotFoundException();
    // Only friends get here (allowedAreas): they may see who the owner is.
    const owner = await this.prisma.user.findUnique({
      where: { id: ownerId },
      select: { id: true, name: true, avatarUrl: true },
    });
    return {
      status: 'ok',
      role: 'VIEWER',
      hasPendingProposal: false,
      context: {
        ownEntryId: null,
        owner: owner
          ? { userId: owner.id, name: owner.name, avatarUrl: owner.avatarUrl }
          : null,
      },
      entry: await this.notebook.buildSharedEntryView(entry),
    };
  }
}
