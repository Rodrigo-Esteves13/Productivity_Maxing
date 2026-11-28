import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from '../push/push.service';
import { ClassGroupAccessService } from './class-group-access.service';
import {
  MAX_PACKS_PER_CLASS_GROUP,
  classGroupPath,
} from './class-groups.constants';

export interface ClassGroupPackSummary {
  id: string;
  packId: string;
  name: string;
  code: string;
  itemCount: number;
  ownerName: string | null;
  sharedById: string;
  createdAt: string;
}

// Task packs shared with the class group. Only the pack owner can share it;
// any member sees and imports it through the normal flow (/packs/:code),
// which is why the code is in the response (a member could already receive it).
@Injectable()
export class ClassGroupPacksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ClassGroupAccessService,
    private readonly push: PushService,
  ) {}

  async list(
    userId: string,
    classGroupId: string,
  ): Promise<ClassGroupPackSummary[]> {
    await this.access.requireMember(userId, classGroupId);
    const rows = await this.prisma.classGroupPack.findMany({
      where: { classGroupId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        sharedById: true,
        createdAt: true,
        pack: {
          select: {
            id: true,
            name: true,
            code: true,
            owner: { select: { name: true } },
            _count: { select: { items: true } },
          },
        },
      },
    });
    return rows.map((row) => ({
      id: row.id,
      packId: row.pack.id,
      name: row.pack.name,
      code: row.pack.code,
      itemCount: row.pack._count.items,
      ownerName: row.pack.owner.name,
      sharedById: row.sharedById,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async share(userId: string, classGroupId: string, packId: string) {
    const { classGroup } = await this.access.requireMember(
      userId,
      classGroupId,
    );
    // Someone else's pack = 404, same as one that does not exist.
    const pack = await this.prisma.taskPack.findFirst({
      where: { id: packId, ownerId: userId },
      select: { id: true, name: true },
    });
    if (!pack) throw new NotFoundException('Task pack not found.');

    const already = await this.prisma.classGroupPack.findUnique({
      where: { classGroupId_packId: { classGroupId, packId } },
      select: { id: true },
    });
    if (already) return already;

    const count = await this.prisma.classGroupPack.count({
      where: { classGroupId },
    });
    if (count >= MAX_PACKS_PER_CLASS_GROUP) {
      throw new BadRequestException(
        `A class can have at most ${MAX_PACKS_PER_CLASS_GROUP} task packs.`,
      );
    }
    const created = await this.prisma.classGroupPack.create({
      data: { classGroupId, packId, sharedById: userId },
      select: { id: true },
    });

    const members = await this.prisma.classGroupMember.findMany({
      where: { classGroupId, userId: { not: userId } },
      select: { userId: true },
    });
    // notifyUser never throws: a failed notification does not break sharing.
    for (const member of members) {
      void this.push.notifyUser(member.userId, 'classGroupPackShared', {
        name: classGroup.name,
        title: pack.name,
        url: `${classGroupPath(classGroupId)}?tab=packs`,
      });
    }
    return created;
  }

  // Whoever shared it or the representative. The pack itself keeps existing.
  async unshare(userId: string, classGroupId: string, linkId: string) {
    const membership = await this.access.requireMember(userId, classGroupId);
    const link = await this.prisma.classGroupPack.findFirst({
      where: { id: linkId, classGroupId },
      select: { id: true, sharedById: true },
    });
    if (!link) throw new NotFoundException('Task pack not found.');
    this.access.assertRepresentativeOrAuthor(
      membership,
      userId,
      link.sharedById,
    );
    await this.prisma.classGroupPack.delete({ where: { id: link.id } });
    return { deleted: true };
  }
}
