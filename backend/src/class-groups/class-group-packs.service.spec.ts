import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ClassGroupRole } from '@prisma/client';
import { ClassGroupAccessService } from './class-group-access.service';
import { ClassGroupPacksService } from './class-group-packs.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { PushService } from '../push/push.service';

// PushService pulls in web-push (ESM); here it only matters that it is called.
jest.mock('../push/push.service', () => ({ PushService: jest.fn() }));

const member = (role: ClassGroupRole) => ({
  role,
  classGroup: { id: 't1', name: 'ClassGroup', membersCanEditNotes: true },
});

function setup() {
  const prisma = {
    classGroupMember: {
      findUnique: jest.fn().mockResolvedValue(member(ClassGroupRole.MEMBER)),
      findMany: jest.fn().mockResolvedValue([{ userId: 'u2' }]),
    },
    taskPack: { findFirst: jest.fn() },
    classGroupPack: {
      findUnique: jest.fn().mockResolvedValue(null),
      findFirst: jest.fn(),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn().mockResolvedValue({ id: 'link-1' }),
      delete: jest.fn(),
    },
  };
  const push = { notifyUser: jest.fn().mockResolvedValue(undefined) };
  const access = new ClassGroupAccessService(
    prisma as unknown as PrismaService,
  );
  const service = new ClassGroupPacksService(
    prisma as unknown as PrismaService,
    access,
    push as unknown as PushService,
  );
  return { prisma, push, service };
}

describe('ClassGroupPacksService', () => {
  it('a non-member gets 404', async () => {
    const { prisma, service } = setup();
    prisma.classGroupMember.findUnique.mockResolvedValue(null);
    await expect(service.list('u1', 't1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('only the pack owner can share it (someone else pack = 404)', async () => {
    const { prisma, service } = setup();
    prisma.taskPack.findFirst.mockResolvedValue(null);
    await expect(service.share('u1', 't1', 'p1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.taskPack.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'p1', ownerId: 'u1' } }),
    );
    expect(prisma.classGroupPack.create).not.toHaveBeenCalled();
  });

  it('sharing notifies the other members', async () => {
    const { prisma, push, service } = setup();
    prisma.taskPack.findFirst.mockResolvedValue({ id: 'p1', name: 'Redes' });
    await service.share('u1', 't1', 'p1');
    expect(prisma.classGroupPack.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { classGroupId: 't1', packId: 'p1', sharedById: 'u1' },
      }),
    );
    expect(push.notifyUser).toHaveBeenCalledWith(
      'u2',
      'classGroupPackShared',
      expect.objectContaining({ title: 'Redes' }),
    );
  });

  it('a member cannot remove a pack someone else shared', async () => {
    const { prisma, service } = setup();
    prisma.classGroupPack.findFirst.mockResolvedValue({
      id: 'link-1',
      sharedById: 'other',
    });
    await expect(service.unshare('u1', 't1', 'link-1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(prisma.classGroupPack.delete).not.toHaveBeenCalled();
  });

  it('the class representative can remove any pack', async () => {
    const { prisma, service } = setup();
    prisma.classGroupMember.findUnique.mockResolvedValue(
      member(ClassGroupRole.REPRESENTATIVE),
    );
    prisma.classGroupPack.findFirst.mockResolvedValue({
      id: 'link-1',
      sharedById: 'other',
    });
    await service.unshare('u1', 't1', 'link-1');
    expect(prisma.classGroupPack.delete).toHaveBeenCalledWith({
      where: { id: 'link-1' },
    });
  });
});
