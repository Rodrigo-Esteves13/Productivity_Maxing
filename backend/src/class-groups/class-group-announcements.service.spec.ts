jest.mock('file-type', () => ({ fileTypeFromBuffer: jest.fn() }));
jest.mock('../push/push.service', () => ({ PushService: jest.fn() }));
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ClassGroupAnnouncementsService } from './class-group-announcements.service';

const AUTHOR = 'user-representative';
const MEMBER = 'user-member';
const OUTSIDER = 'user-outsider';
const CLASS_GROUP = 'class-group-1';

function setup() {
  const prisma = {
    classGroupAnnouncement: {
      findMany: jest.fn(),
      create: jest.fn(),
      deleteMany: jest.fn(),
    },
    classGroupMember: { findMany: jest.fn() },
  };
  const access = {
    requireMember: jest.fn().mockResolvedValue({ role: 'MEMBER' }),
    requireRepresentative: jest
      .fn()
      .mockResolvedValue({ classGroup: { id: CLASS_GROUP, name: 'LEI 2' } }),
  };
  const push = { notifyUser: jest.fn().mockResolvedValue(1) };
  const service = new ClassGroupAnnouncementsService(
    prisma as never,
    access as never,
    push as never,
  );
  return { service, prisma, access, push };
}

describe('ClassGroupAnnouncementsService.list', () => {
  it('checks membership for the caller and scopes by class', async () => {
    const { service, prisma, access } = setup();
    prisma.classGroupAnnouncement.findMany.mockResolvedValue([
      {
        id: 'a1',
        title: 'T',
        body: 'B',
        createdAt: new Date('2026-01-02T03:04:05Z'),
        author: { name: 'Ana' },
      },
      {
        id: 'a2',
        title: 'T2',
        body: 'B2',
        createdAt: new Date('2026-01-01T00:00:00Z'),
        author: null,
      },
    ]);

    const result = await service.list(MEMBER, CLASS_GROUP);

    expect(access.requireMember).toHaveBeenCalledWith(MEMBER, CLASS_GROUP);
    expect(prisma.classGroupAnnouncement.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { classGroupId: CLASS_GROUP }, take: 50 }),
    );
    expect(result).toEqual([
      {
        id: 'a1',
        title: 'T',
        body: 'B',
        createdAt: '2026-01-02T03:04:05.000Z',
        authorName: 'Ana',
      },
      {
        id: 'a2',
        title: 'T2',
        body: 'B2',
        createdAt: '2026-01-01T00:00:00.000Z',
        authorName: null,
      },
    ]);
  });

  it('non member is rejected before any query', async () => {
    const { service, prisma, access } = setup();
    access.requireMember.mockRejectedValue(new ForbiddenException());

    await expect(service.list(OUTSIDER, CLASS_GROUP)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(prisma.classGroupAnnouncement.findMany).not.toHaveBeenCalled();
  });

  it('class not found propagates NotFound', async () => {
    const { service, access } = setup();
    access.requireMember.mockRejectedValue(new NotFoundException());
    await expect(service.list(MEMBER, CLASS_GROUP)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('ClassGroupAnnouncementsService.create', () => {
  it('class representative creates with own authorId and notifies every other member', async () => {
    const { service, prisma, access, push } = setup();
    prisma.classGroupAnnouncement.create.mockResolvedValue({ id: 'a1' });
    prisma.classGroupMember.findMany.mockResolvedValue([
      { userId: MEMBER },
      { userId: 'user-x' },
    ]);

    const result = await service.create(AUTHOR, CLASS_GROUP, {
      title: 'Exam',
      body: 'Monday',
    });

    expect(access.requireRepresentative).toHaveBeenCalledWith(AUTHOR, CLASS_GROUP);
    expect(prisma.classGroupAnnouncement.create).toHaveBeenCalledWith({
      data: { classGroupId: CLASS_GROUP, authorId: AUTHOR, title: 'Exam', body: 'Monday' },
      select: { id: true },
    });
    expect(prisma.classGroupMember.findMany).toHaveBeenCalledWith({
      where: { classGroupId: CLASS_GROUP, userId: { not: AUTHOR } },
      select: { userId: true },
    });
    expect(push.notifyUser).toHaveBeenCalledTimes(2);
    expect(push.notifyUser).toHaveBeenCalledWith(MEMBER, 'classGroupAnnouncement', {
      name: 'LEI 2',
      title: 'Exam',
      url: `/classes/${CLASS_GROUP}`,
    });
    expect(push.notifyUser).not.toHaveBeenCalledWith(
      AUTHOR,
      expect.anything(),
      expect.anything(),
    );
    expect(result).toEqual({ id: 'a1' });
  });

  it('plain member gets Forbidden and nothing is written or pushed', async () => {
    const { service, prisma, access, push } = setup();
    access.requireRepresentative.mockRejectedValue(new ForbiddenException());

    await expect(
      service.create(MEMBER, CLASS_GROUP, { title: 't', body: 'b' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.classGroupAnnouncement.create).not.toHaveBeenCalled();
    expect(push.notifyUser).not.toHaveBeenCalled();
  });

  it('class with no other members sends no push', async () => {
    const { service, prisma, push } = setup();
    prisma.classGroupAnnouncement.create.mockResolvedValue({ id: 'a1' });
    prisma.classGroupMember.findMany.mockResolvedValue([]);
    await service.create(AUTHOR, CLASS_GROUP, { title: 't', body: 'b' });
    expect(push.notifyUser).not.toHaveBeenCalled();
  });
});

describe('ClassGroupAnnouncementsService.remove', () => {
  it('class representative deletes scoped by classGroupId (no cross-class delete)', async () => {
    const { service, prisma, access } = setup();
    prisma.classGroupAnnouncement.deleteMany.mockResolvedValue({ count: 1 });

    await expect(service.remove(AUTHOR, CLASS_GROUP, 'a1')).resolves.toEqual({
      deleted: true,
    });
    expect(access.requireRepresentative).toHaveBeenCalledWith(AUTHOR, CLASS_GROUP);
    expect(prisma.classGroupAnnouncement.deleteMany).toHaveBeenCalledWith({
      where: { id: 'a1', classGroupId: CLASS_GROUP },
    });
  });

  it('announcement of another class or missing gives NotFound', async () => {
    const { service, prisma } = setup();
    prisma.classGroupAnnouncement.deleteMany.mockResolvedValue({ count: 0 });
    await expect(service.remove(AUTHOR, CLASS_GROUP, 'other')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('plain member gets Forbidden before any delete', async () => {
    const { service, prisma, access } = setup();
    access.requireRepresentative.mockRejectedValue(new ForbiddenException());
    await expect(service.remove(MEMBER, CLASS_GROUP, 'a1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(prisma.classGroupAnnouncement.deleteMany).not.toHaveBeenCalled();
  });
});
