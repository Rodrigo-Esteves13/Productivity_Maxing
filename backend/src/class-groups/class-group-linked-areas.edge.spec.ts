jest.mock('file-type', () => ({ fileTypeFromBuffer: jest.fn() }));
jest.mock('../push/push.service', () => ({ PushService: jest.fn() }));
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ClassGroupLinkedAreasService } from './class-group-linked-areas.service';

const OWNER = 'user-owner';
const OTHER = 'user-other';
const CLASS_GROUP = 'class-group-1';
const AREA = 'area-1';

function setup() {
  const prisma = {
    area: { findFirst: jest.fn().mockResolvedValue({ id: AREA }) },
    classGroupLinkedArea: {
      count: jest.fn().mockResolvedValue(0),
      findUnique: jest.fn().mockResolvedValue(null),
      upsert: jest.fn().mockResolvedValue({ id: 'l1' }),
      findFirst: jest.fn(),
      delete: jest.fn().mockResolvedValue({}),
    },
    notebookEntry: { findMany: jest.fn(), findFirst: jest.fn() },
  };
  const access = {
    requireMember: jest.fn().mockResolvedValue({ role: 'MEMBER' }),
    assertRepresentativeOrAuthor: jest.fn(),
  };
  const notebook = { buildSharedEntryView: jest.fn() };
  const service = new ClassGroupLinkedAreasService(
    prisma as never,
    access as never,
    notebook as never,
  );
  return { service, prisma, access, notebook };
}

const LINK = {
  id: 'l1',
  userId: OWNER,
  areaId: AREA,
  user: { name: 'Owner' },
};

describe('ClassGroupLinkedAreasService.link edge cases', () => {
  it('non member is rejected before touching areas', async () => {
    const { service, prisma, access } = setup();
    access.requireMember.mockRejectedValue(new ForbiddenException());
    await expect(service.link(OTHER, CLASS_GROUP, AREA)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(prisma.area.findFirst).not.toHaveBeenCalled();
    expect(prisma.classGroupLinkedArea.upsert).not.toHaveBeenCalled();
  });

  it('area private of someone else gives NotFound and no upsert', async () => {
    const { service, prisma } = setup();
    prisma.area.findFirst.mockResolvedValue(null);
    await expect(service.link(OTHER, CLASS_GROUP, AREA)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.area.findFirst).toHaveBeenCalledWith({
      where: { id: AREA, OR: [{ ownerId: null }, { ownerId: OTHER }] },
      select: { id: true },
    });
    expect(prisma.classGroupLinkedArea.upsert).not.toHaveBeenCalled();
  });

  it('rejects when member is at the cap and counts only own links', async () => {
    const { service, prisma } = setup();
    prisma.classGroupLinkedArea.count.mockResolvedValue(20);
    await expect(service.link(OWNER, CLASS_GROUP, AREA)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(prisma.classGroupLinkedArea.count).toHaveBeenCalledWith({
      where: { classGroupId: CLASS_GROUP, userId: OWNER },
    });
    expect(prisma.classGroupLinkedArea.upsert).not.toHaveBeenCalled();
  });

  it('relinking an already linked subject at the cap succeeds without writing', async () => {
    const { service, prisma } = setup();
    prisma.classGroupLinkedArea.findUnique.mockResolvedValue({ id: 'l1' });
    prisma.classGroupLinkedArea.count.mockResolvedValue(20);
    await expect(service.link(OWNER, CLASS_GROUP, AREA)).resolves.toEqual({
      id: 'l1',
    });
    expect(prisma.classGroupLinkedArea.findUnique).toHaveBeenCalledWith({
      where: {
        classGroupId_userId_areaId: { classGroupId: CLASS_GROUP, userId: OWNER, areaId: AREA },
      },
      select: { id: true },
    });
    expect(prisma.classGroupLinkedArea.upsert).not.toHaveBeenCalled();
  });

  it('one below the cap still links, keyed by caller', async () => {
    const { service, prisma } = setup();
    prisma.classGroupLinkedArea.count.mockResolvedValue(19);
    await expect(service.link(OWNER, CLASS_GROUP, AREA)).resolves.toEqual({
      id: 'l1',
    });
    expect(prisma.classGroupLinkedArea.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          classGroupId_userId_areaId: {
            classGroupId: CLASS_GROUP,
            userId: OWNER,
            areaId: AREA,
          },
        },
        create: { classGroupId: CLASS_GROUP, userId: OWNER, areaId: AREA },
      }),
    );
  });
});

describe('ClassGroupLinkedAreasService.unlink', () => {
  it('missing link in this class gives NotFound, scoped by classGroupId', async () => {
    const { service, prisma } = setup();
    prisma.classGroupLinkedArea.findFirst.mockResolvedValue(null);
    await expect(service.unlink(OWNER, CLASS_GROUP, 'l1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.classGroupLinkedArea.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'l1', classGroupId: CLASS_GROUP } }),
    );
    expect(prisma.classGroupLinkedArea.delete).not.toHaveBeenCalled();
  });

  it('non author non class representative gets Forbidden and link survives', async () => {
    const { service, prisma, access } = setup();
    prisma.classGroupLinkedArea.findFirst.mockResolvedValue(LINK);
    access.assertRepresentativeOrAuthor.mockImplementation(() => {
      throw new ForbiddenException();
    });
    await expect(service.unlink(OTHER, CLASS_GROUP, 'l1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(access.assertRepresentativeOrAuthor).toHaveBeenCalledWith(
      { role: 'MEMBER' },
      OTHER,
      OWNER,
    );
    expect(prisma.classGroupLinkedArea.delete).not.toHaveBeenCalled();
  });

  it('author unlinks own subject', async () => {
    const { service, prisma } = setup();
    prisma.classGroupLinkedArea.findFirst.mockResolvedValue(LINK);
    await expect(service.unlink(OWNER, CLASS_GROUP, 'l1')).resolves.toEqual({
      deleted: true,
    });
    expect(prisma.classGroupLinkedArea.delete).toHaveBeenCalledWith({
      where: { id: 'l1' },
    });
  });
});

describe('ClassGroupLinkedAreasService entries', () => {
  it('listEntries never returns private entries and uses owner of the link', async () => {
    const { service, prisma } = setup();
    prisma.classGroupLinkedArea.findFirst.mockResolvedValue(LINK);
    prisma.notebookEntry.findMany.mockResolvedValue([
      {
        id: 'e1',
        title: 'T',
        entryType: 'CLASS',
        classNumber: 1,
        date: new Date('2026-03-01T00:00:00Z'),
      },
    ]);
    const result = await service.listEntries(OTHER, CLASS_GROUP, 'l1');
    expect(prisma.notebookEntry.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: OWNER, areaId: AREA, privateFromFriends: false },
        take: 200,
      }),
    );
    expect(result[0].date).toBe('2026-03-01T00:00:00.000Z');
  });

  it('listEntries non member is rejected before link lookup', async () => {
    const { service, prisma, access } = setup();
    access.requireMember.mockRejectedValue(new ForbiddenException());
    await expect(
      service.listEntries(OTHER, CLASS_GROUP, 'l1'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.classGroupLinkedArea.findFirst).not.toHaveBeenCalled();
  });

  it('listEntries unknown link gives NotFound', async () => {
    const { service, prisma } = setup();
    prisma.classGroupLinkedArea.findFirst.mockResolvedValue(null);
    await expect(service.listEntries(OTHER, CLASS_GROUP, 'x')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.notebookEntry.findMany).not.toHaveBeenCalled();
  });

  it('getEntry private or missing entry is NotFound', async () => {
    const { service, prisma, notebook } = setup();
    prisma.classGroupLinkedArea.findFirst.mockResolvedValue(LINK);
    prisma.notebookEntry.findFirst.mockResolvedValue(null);
    await expect(
      service.getEntry(OTHER, CLASS_GROUP, 'l1', 'e1'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.notebookEntry.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'e1',
          userId: OWNER,
          areaId: AREA,
          privateFromFriends: false,
        },
      }),
    );
    expect(notebook.buildSharedEntryView).not.toHaveBeenCalled();
  });

  it('getEntry returns owner name and shared view', async () => {
    const { service, prisma, notebook } = setup();
    prisma.classGroupLinkedArea.findFirst.mockResolvedValue(LINK);
    const entry = { id: 'e1' };
    prisma.notebookEntry.findFirst.mockResolvedValue(entry);
    notebook.buildSharedEntryView.mockResolvedValue({ view: true });
    await expect(service.getEntry(OTHER, CLASS_GROUP, 'l1', 'e1')).resolves.toEqual({
      ownerName: 'Owner',
      entry: { view: true },
    });
    expect(notebook.buildSharedEntryView).toHaveBeenCalledWith(entry);
  });

  it('getEntry non member is rejected', async () => {
    const { service, access } = setup();
    access.requireMember.mockRejectedValue(new ForbiddenException());
    await expect(
      service.getEntry(OTHER, CLASS_GROUP, 'l1', 'e1'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
