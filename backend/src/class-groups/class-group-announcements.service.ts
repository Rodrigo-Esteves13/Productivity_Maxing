import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from '../push/push.service';
import { ClassGroupAccessService } from './class-group-access.service';
import { CreateAnnouncementDto } from './dto/class-group.dto';
import {
  ANNOUNCEMENTS_PAGE_SIZE,
  classGroupPath,
} from './class-groups.constants';

@Injectable()
export class ClassGroupAnnouncementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ClassGroupAccessService,
    private readonly push: PushService,
  ) {}

  async list(userId: string, classGroupId: string) {
    await this.access.requireMember(userId, classGroupId);
    const rows = await this.prisma.classGroupAnnouncement.findMany({
      where: { classGroupId },
      orderBy: { createdAt: 'desc' },
      take: ANNOUNCEMENTS_PAGE_SIZE,
      select: {
        id: true,
        title: true,
        body: true,
        createdAt: true,
        author: { select: { name: true } },
      },
    });
    return rows.map(({ author, createdAt, ...row }) => ({
      ...row,
      createdAt: createdAt.toISOString(),
      authorName: author?.name ?? null,
    }));
  }

  async create(
    userId: string,
    classGroupId: string,
    dto: CreateAnnouncementDto,
  ) {
    const { classGroup } = await this.access.requireRepresentative(
      userId,
      classGroupId,
    );
    const announcement = await this.prisma.classGroupAnnouncement.create({
      data: {
        classGroupId,
        authorId: userId,
        title: dto.title,
        body: dto.body,
      },
      select: { id: true },
    });
    const members = await this.prisma.classGroupMember.findMany({
      where: { classGroupId, userId: { not: userId } },
      select: { userId: true },
    });
    // notifyUser never throws: a failed notification does not break publishing.
    for (const member of members) {
      void this.push.notifyUser(member.userId, 'classGroupAnnouncement', {
        name: classGroup.name,
        title: dto.title,
        url: classGroupPath(classGroupId),
      });
    }
    return announcement;
  }

  async remove(userId: string, classGroupId: string, announcementId: string) {
    await this.access.requireRepresentative(userId, classGroupId);
    const { count } = await this.prisma.classGroupAnnouncement.deleteMany({
      where: { id: announcementId, classGroupId },
    });
    if (count === 0) throw new NotFoundException('Announcement not found.');
    return { deleted: true };
  }
}
