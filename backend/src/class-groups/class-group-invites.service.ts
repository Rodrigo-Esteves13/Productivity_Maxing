import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from '../push/push.service';
import { areFriends } from '../social/friendship.util';
import { ClassGroupAccessService } from './class-group-access.service';
import { ClassGroupsService } from './class-groups.service';
import { InviteToClassGroupDto } from './dto/class-group.dto';
import {
  MAX_PENDING_INVITES_PER_USER,
  CLASS_GROUPS_PATH,
} from './class-groups.constants';

export interface ClassGroupInviter {
  id: string;
  role: string;
}

// Direct invites: a member invites a friend; an admin invites any
// account (by email). They stay pending until the person accepts or declines.
@Injectable()
export class ClassGroupInvitesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ClassGroupAccessService,
    private readonly classGroups: ClassGroupsService,
    private readonly push: PushService,
  ) {}

  async invite(
    inviter: ClassGroupInviter,
    classGroupId: string,
    dto: InviteToClassGroupDto,
  ) {
    const { classGroup } = await this.access.requireMember(
      inviter.id,
      classGroupId,
    );
    const targetId = await this.resolveTarget(inviter, dto);
    if (targetId === inviter.id) {
      throw new BadRequestException('You are already in this class.');
    }

    const alreadyMember = await this.prisma.classGroupMember.findUnique({
      where: { classGroupId_userId: { classGroupId, userId: targetId } },
      select: { id: true },
    });
    if (alreadyMember) {
      throw new BadRequestException('This person is already in the class.');
    }
    const pending = await this.prisma.classGroupInvite.count({
      where: { userId: targetId },
    });
    if (pending >= MAX_PENDING_INVITES_PER_USER) {
      throw new BadRequestException('This person has too many invites.');
    }

    // Inviting again does not duplicate or notify again.
    const existing = await this.prisma.classGroupInvite.findUnique({
      where: { classGroupId_userId: { classGroupId, userId: targetId } },
      select: { id: true },
    });
    if (existing) return { id: existing.id };

    const invite = await this.prisma.classGroupInvite.create({
      data: { classGroupId, userId: targetId, invitedById: inviter.id },
      select: { id: true, invitedBy: { select: { name: true } } },
    });
    void this.push.notifyUser(targetId, 'classGroupInvited', {
      name: invite.invitedBy?.name ?? '',
      title: classGroup.name,
      url: CLASS_GROUPS_PATH,
    });
    return { id: invite.id };
  }

  /** Own pending invites, for the class groups page. */
  async listMine(userId: string) {
    const rows = await this.prisma.classGroupInvite.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        createdAt: true,
        classGroup: {
          select: { name: true, _count: { select: { members: true } } },
        },
        invitedBy: { select: { name: true } },
      },
    });
    return rows.map((row) => ({
      id: row.id,
      createdAt: row.createdAt.toISOString(),
      classGroupName: row.classGroup.name,
      memberCount: row.classGroup._count.members,
      invitedByName: row.invitedBy?.name ?? null,
    }));
  }

  async accept(userId: string, inviteId: string) {
    const invite = await this.findOwned(userId, inviteId);
    const result = await this.classGroups.addMember(
      invite.classGroupId,
      userId,
    );
    await this.prisma.classGroupInvite.deleteMany({
      where: { id: inviteId, userId },
    });
    return result;
  }

  async decline(userId: string, inviteId: string) {
    const { count } = await this.prisma.classGroupInvite.deleteMany({
      where: { id: inviteId, userId },
    });
    if (count === 0) throw new NotFoundException('Invite not found.');
  }

  private async findOwned(userId: string, inviteId: string) {
    const invite = await this.prisma.classGroupInvite.findFirst({
      where: { id: inviteId, userId },
      select: { classGroupId: true },
    });
    if (!invite) throw new NotFoundException('Invite not found.');
    return invite;
  }

  // Regular member: friends only, by id. Admin: any account, by id or
  // email. Always a generic 404 (does not reveal whether the account exists).
  private async resolveTarget(
    inviter: ClassGroupInviter,
    dto: InviteToClassGroupDto,
  ): Promise<string> {
    const isAdmin = inviter.role === Role.ADMIN;
    if (dto.userId) {
      const user = await this.prisma.user.findUnique({
        where: { id: dto.userId },
        select: { id: true },
      });
      const allowed =
        user &&
        (isAdmin || (await areFriends(this.prisma, inviter.id, user.id)));
      if (!allowed) throw new NotFoundException('User not found.');
      return user.id;
    }
    if (dto.email && isAdmin) {
      const user = await this.prisma.user.findUnique({
        where: { email: dto.email },
        select: { id: true },
      });
      if (!user) throw new NotFoundException('User not found.');
      return user.id;
    }
    throw new NotFoundException('User not found.');
  }
}
