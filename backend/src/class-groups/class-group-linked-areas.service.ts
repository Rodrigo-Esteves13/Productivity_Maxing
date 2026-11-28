import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotebookService } from '../notebook/notebook.service';
import { assertAreaAccessible } from '../areas/area-access';
import { ClassGroupAccessService } from './class-group-access.service';
import {
  LINKED_ENTRIES_PAGE_SIZE,
  MAX_LINKED_AREAS_PER_MEMBER,
} from './class-groups.constants';

const entryCountKey = (userId: string, areaId: string) => `${userId}|${areaId}`;

// Notebook courses that a member publishes to the class group. The other members
// read the entries (never the private ones: privateFromFriends), without editing.
@Injectable()
export class ClassGroupLinkedAreasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ClassGroupAccessService,
    private readonly notebook: NotebookService,
  ) {}

  async list(userId: string, classGroupId: string) {
    await this.access.requireMember(userId, classGroupId);
    const links = await this.prisma.classGroupLinkedArea.findMany({
      where: { classGroupId },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        userId: true,
        areaId: true,
        user: { select: { name: true } },
        area: { select: { name: true, colorHex: true } },
      },
    });
    const counts = await this.countEntriesPerLink(links);
    return links.map((link) => ({
      id: link.id,
      userId: link.userId,
      ownerName: link.user.name,
      areaId: link.areaId,
      areaName: link.area.name,
      areaColor: link.area.colorHex,
      entryCount: counts.get(entryCountKey(link.userId, link.areaId)) ?? 0,
    }));
  }

  /** A single groupBy for all shared courses (non-private entries only). */
  private async countEntriesPerLink(
    links: { userId: string; areaId: string }[],
  ): Promise<Map<string, number>> {
    if (links.length === 0) return new Map();
    const rows = await this.prisma.notebookEntry.groupBy({
      by: ['userId', 'areaId'],
      where: {
        privateFromFriends: false,
        OR: links.map((link) => ({
          userId: link.userId,
          areaId: link.areaId,
        })),
      },
      _count: { _all: true },
    });
    return new Map(
      rows.map((row) => [
        entryCountKey(row.userId, row.areaId),
        row._count._all,
      ]),
    );
  }

  async link(userId: string, classGroupId: string, areaId: string) {
    await this.access.requireMember(userId, classGroupId);
    await assertAreaAccessible(this.prisma, userId, areaId);
    const where = {
      classGroupId_userId_areaId: { classGroupId, userId, areaId },
    };
    // Relinking an already shared course takes no slot: the cap only counts
    // new links.
    const existing = await this.prisma.classGroupLinkedArea.findUnique({
      where,
      select: { id: true },
    });
    if (existing) return existing;
    const count = await this.prisma.classGroupLinkedArea.count({
      where: { classGroupId, userId },
    });
    if (count >= MAX_LINKED_AREAS_PER_MEMBER) {
      throw new BadRequestException(
        `You can share at most ${MAX_LINKED_AREAS_PER_MEMBER} subjects in a class.`,
      );
    }
    return this.prisma.classGroupLinkedArea.upsert({
      where,
      create: { classGroupId, userId, areaId },
      update: {},
      select: { id: true },
    });
  }

  async unlink(userId: string, classGroupId: string, linkId: string) {
    const membership = await this.access.requireMember(userId, classGroupId);
    const link = await this.findLinkOrThrow(classGroupId, linkId);
    this.access.assertRepresentativeOrAuthor(membership, userId, link.userId);
    await this.prisma.classGroupLinkedArea.delete({ where: { id: link.id } });
    return { deleted: true };
  }

  async listEntries(userId: string, classGroupId: string, linkId: string) {
    await this.access.requireMember(userId, classGroupId);
    const link = await this.findLinkOrThrow(classGroupId, linkId);
    const entries = await this.prisma.notebookEntry.findMany({
      where: {
        userId: link.userId,
        areaId: link.areaId,
        privateFromFriends: false,
      },
      orderBy: { date: 'desc' },
      take: LINKED_ENTRIES_PAGE_SIZE,
      select: {
        id: true,
        title: true,
        entryType: true,
        classNumber: true,
        date: true,
      },
    });
    return entries.map((entry) => ({
      ...entry,
      date: entry.date.toISOString(),
    }));
  }

  async getEntry(
    userId: string,
    classGroupId: string,
    linkId: string,
    entryId: string,
  ) {
    await this.access.requireMember(userId, classGroupId);
    const link = await this.findLinkOrThrow(classGroupId, linkId);
    // Private entry = 404, same as one that does not exist.
    const entry = await this.prisma.notebookEntry.findFirst({
      where: {
        id: entryId,
        userId: link.userId,
        areaId: link.areaId,
        privateFromFriends: false,
      },
      include: {
        area: { select: { name: true, colorHex: true } },
        photos: { orderBy: { position: 'asc' } },
        attachments: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!entry) throw new NotFoundException('Entry not found.');
    return {
      ownerName: link.user.name,
      entry: await this.notebook.buildSharedEntryView(entry),
    };
  }

  private async findLinkOrThrow(classGroupId: string, linkId: string) {
    const link = await this.prisma.classGroupLinkedArea.findFirst({
      where: { id: linkId, classGroupId },
      select: {
        id: true,
        userId: true,
        areaId: true,
        user: { select: { name: true } },
      },
    });
    if (!link) throw new NotFoundException('Subject not found.');
    return link;
  }
}
