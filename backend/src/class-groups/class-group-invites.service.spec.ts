import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ClassGroupInvitesService } from './class-group-invites.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { PushService } from '../push/push.service';
import type { ClassGroupAccessService } from './class-group-access.service';
import type { ClassGroupsService } from './class-groups.service';

// `file-type` is ESM only (comes via ClassGroupsService); the tests do not validate files.
jest.mock('file-type', () => ({ fileTypeFromBuffer: jest.fn() }));

const CLASS_GROUP = 'class-group-1';
const ME = 'me';
const FRIEND = 'friend';

function setup(opts: { friends?: boolean; member?: boolean } = {}) {
  const prisma = {
    user: {
      findUnique: jest.fn(
        ({ where }: { where: { id?: string; email?: string } }) =>
          Promise.resolve(
            where.id === FRIEND || where.email === 'a@b.pt'
              ? { id: FRIEND }
              : null,
          ),
      ),
    },
    friendship: {
      findFirst: jest
        .fn()
        .mockResolvedValue(opts.friends === false ? null : { id: 'f' }),
    },
    classGroupMember: {
      findUnique: jest.fn().mockResolvedValue(opts.member ? { id: 'm' } : null),
    },
    classGroupInvite: {
      count: jest.fn().mockResolvedValue(0),
      findUnique: jest.fn().mockResolvedValue(null),
      findFirst: jest.fn().mockResolvedValue({ classGroupId: CLASS_GROUP }),
      create: jest
        .fn()
        .mockResolvedValue({ id: 'inv', invitedBy: { name: 'Ana' } }),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const access = {
    requireMember: jest.fn().mockResolvedValue({ classGroup: { name: 'LEI' } }),
  };
  const classGroups = {
    addMember: jest.fn().mockResolvedValue({ id: CLASS_GROUP }),
  };
  const push = { notifyUser: jest.fn() };
  const service = new ClassGroupInvitesService(
    prisma as unknown as PrismaService,
    access as unknown as ClassGroupAccessService,
    classGroups as unknown as ClassGroupsService,
    push as unknown as PushService,
  );
  return { service, prisma, classGroups, push };
}

const member = { id: ME, role: 'USER' };
const admin = { id: ME, role: 'ADMIN' };

describe('ClassGroupInvitesService', () => {
  it('a member can invite a friend and the friend is notified', async () => {
    const { service, push } = setup();
    await service.invite(member, CLASS_GROUP, { userId: FRIEND });
    expect(push.notifyUser).toHaveBeenCalledWith(
      FRIEND,
      'classGroupInvited',
      expect.objectContaining({ title: 'LEI' }),
    );
  });

  it('a member cannot invite someone who is not a friend', async () => {
    const { service } = setup({ friends: false });
    await expect(
      service.invite(member, CLASS_GROUP, { userId: FRIEND }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('only admins can invite by email', async () => {
    const { service } = setup();
    await expect(
      service.invite(member, CLASS_GROUP, { email: 'a@b.pt' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.invite(admin, CLASS_GROUP, { email: 'a@b.pt' }),
    ).resolves.toEqual({ id: 'inv' });
  });

  it('refuses inviting someone already in the class', async () => {
    const { service } = setup({ member: true });
    await expect(
      service.invite(member, CLASS_GROUP, { userId: FRIEND }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('accept joins through addMember and removes the invite', async () => {
    const { service, classGroups, prisma } = setup();
    await service.accept(FRIEND, 'inv');
    expect(classGroups.addMember).toHaveBeenCalledWith(CLASS_GROUP, FRIEND);
    expect(prisma.classGroupInvite.deleteMany).toHaveBeenCalledWith({
      where: { id: 'inv', userId: FRIEND },
    });
  });

  it('cannot accept or decline someone else invite', async () => {
    const { service, prisma } = setup();
    prisma.classGroupInvite.findFirst.mockResolvedValue(null);
    prisma.classGroupInvite.deleteMany.mockResolvedValue({ count: 0 });
    await expect(service.accept('other', 'inv')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.decline('other', 'inv')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
