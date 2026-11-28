import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ClassGroupRole } from '@prisma/client';
import { randomInt } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { ClassGroupAccessService } from './class-group-access.service';
import { ClassGroupFilesService } from './class-group-files.service';
import {
  CreateClassGroupDto,
  TransferRepresentativeDto,
  UpdateClassGroupDto,
} from './dto/class-group.dto';
import {
  INVITE_CODE_ALPHABET,
  INVITE_CODE_LENGTH,
  MAX_MEMBERS_PER_CLASS_GROUP,
  MAX_CLASS_GROUPS_PER_USER,
} from './class-groups.constants';
import { isUniqueViolation } from '../common/prisma-errors';

const INVITE_CODE_ATTEMPTS = 5;

function generateInviteCode(): string {
  return Array.from(
    { length: INVITE_CODE_LENGTH },
    () => INVITE_CODE_ALPHABET[randomInt(INVITE_CODE_ALPHABET.length)],
  ).join('');
}

export type ClassmateFriendStatus =
  'NONE' | 'FRIEND' | 'REQUESTED' | 'INCOMING' | 'BLOCKED';

@Injectable()
export class ClassGroupsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ClassGroupAccessService,
    private readonly files: ClassGroupFilesService,
  ) {}

  async listMine(userId: string) {
    const memberships = await this.prisma.classGroupMember.findMany({
      where: { userId },
      orderBy: { joinedAt: 'asc' },
      select: {
        role: true,
        classGroup: {
          select: {
            id: true,
            name: true,
            description: true,
            _count: { select: { members: true } },
            // Only the most recent: the frontend compares with the last one the
            // person saw and shows "new announcement" (those without push also see it).
            announcements: {
              orderBy: { createdAt: 'desc' },
              take: 1,
              select: { createdAt: true },
            },
          },
        },
      },
    });
    return memberships.map(({ role, classGroup }) => ({
      id: classGroup.id,
      name: classGroup.name,
      description: classGroup.description,
      memberCount: classGroup._count.members,
      myRole: role,
      latestAnnouncementAt:
        classGroup.announcements[0]?.createdAt.toISOString() ?? null,
    }));
  }

  async create(userId: string, dto: CreateClassGroupDto) {
    await this.assertCanJoinMore(userId);
    for (let attempt = 0; attempt < INVITE_CODE_ATTEMPTS; attempt++) {
      try {
        return await this.prisma.classGroup.create({
          data: {
            name: dto.name,
            description: dto.description || null,
            inviteCode: generateInviteCode(),
            createdById: userId,
            members: {
              create: { userId, role: ClassGroupRole.REPRESENTATIVE },
            },
          },
          select: { id: true },
        });
      } catch (err) {
        if (!isUniqueViolation(err)) throw err;
      }
    }
    throw new ConflictException('Could not create the class. Try again.');
  }

  async join(userId: string, code: string) {
    const classGroup = await this.prisma.classGroup.findUnique({
      where: { inviteCode: code },
      select: { id: true },
    });
    if (!classGroup) throw new NotFoundException('Invalid invite code.');
    return this.addMember(classGroup.id, userId);
  }

  /** Joins a class group (by code or accepted invite), with the limits. */
  async addMember(classGroupId: string, userId: string) {
    const classGroup = await this.prisma.classGroup.findUnique({
      where: { id: classGroupId },
      select: { id: true, _count: { select: { members: true } } },
    });
    if (!classGroup) throw new NotFoundException('Class not found.');

    const existing = await this.prisma.classGroupMember.findUnique({
      where: { classGroupId_userId: { classGroupId: classGroup.id, userId } },
      select: { id: true },
    });
    if (existing) return { id: classGroup.id };

    if (classGroup._count.members >= MAX_MEMBERS_PER_CLASS_GROUP) {
      throw new BadRequestException('This class is full.');
    }
    await this.assertCanJoinMore(userId);
    try {
      await this.prisma.classGroupMember.create({
        data: { classGroupId: classGroup.id, userId },
      });
    } catch (err) {
      // Two requests at the same time: the second finds the first.
      if (!isUniqueViolation(err)) throw err;
    }
    return { id: classGroup.id };
  }

  async get(userId: string, classGroupId: string) {
    const membership = await this.access.requireMember(userId, classGroupId);
    await this.ensureRepresentative(classGroupId);
    const classGroup = await this.prisma.classGroup.findUniqueOrThrow({
      where: { id: classGroupId },
      select: {
        id: true,
        name: true,
        description: true,
        inviteCode: true,
        membersCanEditNotes: true,
        members: {
          orderBy: { joinedAt: 'asc' },
          select: {
            role: true,
            joinedAt: true,
            user: { select: { id: true, name: true, avatarUrl: true } },
          },
        },
      },
    });
    const myRole =
      classGroup.members.find((m) => m.user.id === userId)?.role ??
      membership.role;
    const friendStatus = await this.friendStatusWith(
      userId,
      classGroup.members.map((m) => m.user.id).filter((id) => id !== userId),
    );
    return {
      ...classGroup,
      myRole,
      canEditNotes: this.access.canEditNotes({ ...membership, role: myRole }),
      members: classGroup.members.map((m) => ({
        userId: m.user.id,
        name: m.user.name,
        avatarUrl: m.user.avatarUrl,
        role: m.role,
        joinedAt: m.joinedAt.toISOString(),
        friendStatus: friendStatus.get(m.user.id) ?? 'NONE',
      })),
    };
  }

  /**
   * So the Members tab can link to Social: who is already a friend (opens the
   * profile), who has a pending request and who can be added. Blocks count as
   * BLOCKED so the button does not appear.
   */
  private async friendStatusWith(
    userId: string,
    others: string[],
  ): Promise<Map<string, ClassmateFriendStatus>> {
    const result = new Map<string, ClassmateFriendStatus>();
    if (others.length === 0) return result;
    const [friendships, blocks] = await Promise.all([
      this.prisma.friendship.findMany({
        where: {
          OR: [
            { requesterId: userId, addresseeId: { in: others } },
            { addresseeId: userId, requesterId: { in: others } },
          ],
        },
        select: { requesterId: true, addresseeId: true, status: true },
      }),
      this.prisma.userBlock.findMany({
        where: {
          OR: [
            { blockerId: userId, blockedId: { in: others } },
            { blockedId: userId, blockerId: { in: others } },
          ],
        },
        select: { blockerId: true, blockedId: true },
      }),
    ]);
    for (const f of friendships) {
      const other = f.requesterId === userId ? f.addresseeId : f.requesterId;
      result.set(
        other,
        f.status === 'ACCEPTED'
          ? 'FRIEND'
          : f.requesterId === userId
            ? 'REQUESTED'
            : 'INCOMING',
      );
    }
    for (const b of blocks) {
      result.set(b.blockerId === userId ? b.blockedId : b.blockerId, 'BLOCKED');
    }
    return result;
  }

  async update(userId: string, classGroupId: string, dto: UpdateClassGroupDto) {
    await this.access.requireRepresentative(userId, classGroupId);
    await this.prisma.classGroup.update({
      where: { id: classGroupId },
      data: {
        name: dto.name,
        description:
          dto.description === undefined ? undefined : dto.description || null,
        membersCanEditNotes: dto.membersCanEditNotes,
      },
    });
    return this.get(userId, classGroupId);
  }

  async regenerateInviteCode(userId: string, classGroupId: string) {
    await this.access.requireRepresentative(userId, classGroupId);
    for (let attempt = 0; attempt < INVITE_CODE_ATTEMPTS; attempt++) {
      try {
        return await this.prisma.classGroup.update({
          where: { id: classGroupId },
          data: { inviteCode: generateInviteCode() },
          select: { inviteCode: true },
        });
      } catch (err) {
        if (!isUniqueViolation(err)) throw err;
      }
    }
    throw new ConflictException('Could not create a new code. Try again.');
  }

  async remove(userId: string, classGroupId: string) {
    await this.access.requireRepresentative(userId, classGroupId);
    await this.deleteClassGroup(classGroupId);
    return { deleted: true };
  }

  async leave(userId: string, classGroupId: string) {
    const membership = await this.access.requireMember(userId, classGroupId);
    const others = await this.prisma.classGroupMember.count({
      where: { classGroupId, userId: { not: userId } },
    });
    if (others === 0) {
      await this.deleteClassGroup(classGroupId);
      return { left: true, deleted: true };
    }
    if (membership.role === ClassGroupRole.REPRESENTATIVE) {
      throw new BadRequestException(
        'Make another member the class representative before leaving.',
      );
    }
    await this.removeMembership(classGroupId, userId);
    return { left: true, deleted: false };
  }

  async removeMember(
    userId: string,
    classGroupId: string,
    targetUserId: string,
  ) {
    await this.access.requireRepresentative(userId, classGroupId);
    if (targetUserId === userId) {
      throw new BadRequestException('Use Leave to leave the class.');
    }
    const removed = await this.removeMembership(classGroupId, targetUserId);
    if (!removed) throw new NotFoundException('Member not found.');
    return { removed: true };
  }

  async transferRepresentative(
    userId: string,
    classGroupId: string,
    dto: TransferRepresentativeDto,
  ) {
    await this.access.requireRepresentative(userId, classGroupId);
    if (dto.userId === userId) {
      throw new BadRequestException(
        'You are already the class representative.',
      );
    }
    const target = await this.prisma.classGroupMember.findUnique({
      where: { classGroupId_userId: { classGroupId, userId: dto.userId } },
      select: { id: true },
    });
    if (!target) throw new NotFoundException('Member not found.');
    await this.prisma.$transaction([
      this.prisma.classGroupMember.update({
        where: { id: target.id },
        data: { role: ClassGroupRole.REPRESENTATIVE },
      }),
      this.prisma.classGroupMember.update({
        where: { classGroupId_userId: { classGroupId, userId } },
        data: { role: ClassGroupRole.MEMBER },
      }),
    ]);
    return this.get(userId, classGroupId);
  }

  private async assertCanJoinMore(userId: string): Promise<void> {
    const count = await this.prisma.classGroupMember.count({
      where: { userId },
    });
    if (count >= MAX_CLASS_GROUPS_PER_USER) {
      throw new BadRequestException(
        `You can be in at most ${MAX_CLASS_GROUPS_PER_USER} classes.`,
      );
    }
  }

  // Leaving or being removed also removes the courses that person published.
  private async removeMembership(
    classGroupId: string,
    userId: string,
  ): Promise<boolean> {
    const [, , removed] = await this.prisma.$transaction([
      this.prisma.classGroupLinkedArea.deleteMany({
        where: { classGroupId, userId },
      }),
      this.prisma.classGroupPack.deleteMany({
        where: { classGroupId, sharedById: userId },
      }),
      this.prisma.classGroupMember.deleteMany({
        where: { classGroupId, userId },
      }),
    ]);
    return removed.count > 0;
  }

  private async deleteClassGroup(classGroupId: string): Promise<void> {
    await this.files.removeAllFor(classGroupId);
    await this.prisma.classGroup.delete({ where: { id: classGroupId } });
  }

  // If the representative's account is deleted, the oldest member becomes
  // representative so the class group is never left without someone to manage it.
  private async ensureRepresentative(classGroupId: string): Promise<void> {
    const representatives = await this.prisma.classGroupMember.count({
      where: { classGroupId, role: ClassGroupRole.REPRESENTATIVE },
    });
    if (representatives > 0) return;
    const oldest = await this.prisma.classGroupMember.findFirst({
      where: { classGroupId },
      orderBy: { joinedAt: 'asc' },
      select: { id: true },
    });
    if (oldest) {
      await this.prisma.classGroupMember.update({
        where: { id: oldest.id },
        data: { role: ClassGroupRole.REPRESENTATIVE },
      });
    }
  }
}
