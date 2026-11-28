// PushService and TasksService pull in ESM dependencies that jest does not transform;
// here it only matters that it exists.
jest.mock('../push/push.service', () => ({ PushService: class {} }));
jest.mock('../tasks/tasks.service', () => ({ TasksService: class {} }));

import { NotFoundException } from '@nestjs/common';
import { TaskPackSyncService, diffShared } from './task-pack-sync.service';
import type { PackSharedFields } from './task-pack-sync.service';

const base: PackSharedFields = {
  title: 'Relatorio',
  date: '2026-11-20T00:00:00.000Z',
  weightPercentage: 20,
  effort: null,
  dateCertainty: 'UNKNOWN',
  availableFrom: null,
  isBlocked: false,
  submissionDate: null,
};

describe('diffShared', () => {
  it('only returns the fields that changed, with the new value', () => {
    expect(
      diffShared(base, {
        ...base,
        date: '2026-11-27T00:00:00.000Z',
        dateCertainty: 'EXACT',
      }),
    ).toEqual({ date: '2026-11-27T00:00:00.000Z', dateCertainty: 'EXACT' });
  });

  it('the submission of a two-phase assignment also goes in the update', () => {
    expect(
      diffShared(base, { ...base, submissionDate: '2026-11-18T00:00:00.000Z' }),
    ).toEqual({ submissionDate: '2026-11-18T00:00:00.000Z' });
  });

  it('without changes returns empty', () => {
    expect(diffShared(base, { ...base })).toEqual({});
  });
});

describe('TaskPackSyncService (posse)', () => {
  const prisma = {
    taskPack: { findFirst: jest.fn() },
    taskPackItem: { findMany: jest.fn().mockResolvedValue([]) },
    taskPackUpdate: { findFirst: jest.fn() },
  };
  const tasks = { update: jest.fn() };
  const push = { notifyUserOnce: jest.fn() };
  const service = new TaskPackSyncService(
    prisma as never,
    tasks as never,
    push as never,
  );

  beforeEach(() => jest.clearAllMocks());

  it('publish looks up the pack by id AND by owner', async () => {
    prisma.taskPack.findFirst.mockResolvedValue(null);
    await expect(service.publish('intruso', 'pack-1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    // Linking old packs only touches pack items of the owner.
    expect(prisma.taskPackItem.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          packId: 'pack-1',
          pack: { ownerId: 'intruso' },
          sourceTaskId: null,
          legacyLinkCheckedAt: null,
        },
      }),
    );
    expect(prisma.taskPack.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'pack-1', ownerId: 'intruso' },
      }),
    );
  });

  it('accept only finds PENDING requests of the user and never touches the task of another', async () => {
    prisma.taskPackUpdate.findFirst.mockResolvedValue(null);
    await expect(service.accept('intruso', 'upd-1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.taskPackUpdate.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'upd-1',
          userId: 'intruso',
          status: 'PENDING',
          task: { deletedAt: null },
        },
      }),
    );
    expect(tasks.update).not.toHaveBeenCalled();
  });
});

describe('TaskPackSyncService (batch queries)', () => {
  const DUE = new Date('2026-11-20T00:00:00.000Z');
  const LATER = new Date('2026-11-27T00:00:00.000Z');
  const OWNER = 'owner';

  function build() {
    const prisma = {
      taskPack: { findFirst: jest.fn() },
      taskPackItem: {
        findMany: jest.fn(),
        update: jest.fn((a: unknown) => a),
        updateMany: jest.fn((a: unknown) => a),
      },
      task: { findMany: jest.fn(), updateMany: jest.fn((a: unknown) => a) },
      taskPackUpdate: {
        create: jest.fn((a: unknown) => a),
        deleteMany: jest.fn(),
      },
      $transaction: jest.fn(() => Promise.resolve([])),
    };
    const service = new TaskPackSyncService(
      prisma as never,
      {} as never,
      { notifyUserOnce: jest.fn() } as never,
    );
    return { prisma, service };
  }

  it('publish loads the imported tasks of all items with a single findMany', async () => {
    const { prisma, service } = build();
    prisma.taskPackItem.findMany.mockResolvedValue([]);
    const item = (id: string) => ({
      id,
      version: 1,
      title: 'T',
      dueDate: DUE,
      weightPercentage: 10,
      effort: null,
      dateCertainty: 'EXACT',
      availableFrom: null,
      isBlocked: false,
      submissionDate: null,
      sourceTask: {
        title: 'T',
        date: LATER,
        weightPercentage: 10,
        effort: null,
        dateCertainty: 'EXACT',
        availableFrom: null,
        isBlocked: false,
        submissionDate: null,
      },
    });
    prisma.taskPack.findFirst.mockResolvedValue({
      id: 'p',
      name: 'Pack',
      owner: { name: 'O' },
      items: [item('i1'), item('i2'), item('i3')],
    });
    prisma.task.findMany.mockResolvedValue([]);

    await service.publish(OWNER, 'p');

    expect(prisma.task.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.task.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { packItemId: { in: ['i1', 'i2', 'i3'] } },
      }),
    );
  });

  it('linkLegacyItems uses two findMany and one updateMany per item with matches', async () => {
    const { prisma, service } = build();
    const items = [
      { id: 'i1', title: 'A', dueDate: DUE, areaId: null, version: 1 },
      { id: 'i2', title: 'B', dueDate: DUE, areaId: null, version: 2 },
    ];
    prisma.taskPackItem.findMany.mockResolvedValue(items);
    prisma.taskPack.findFirst.mockResolvedValue(null);
    prisma.task.findMany
      .mockResolvedValueOnce([
        { id: 'src-a', title: 'A', date: DUE, areaId: null },
      ])
      .mockResolvedValueOnce([
        { id: 'o1', title: 'A', date: DUE, areaId: null },
        { id: 'o2', title: 'A', date: LATER, areaId: null },
      ]);

    await expect(service.publish(OWNER, 'p')).rejects.toBeInstanceOf(
      NotFoundException,
    );

    expect(prisma.task.findMany).toHaveBeenCalledTimes(2);
    // Every searched item is marked, matched or not (B-35).
    expect(prisma.taskPackItem.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['i1', 'i2'] }, pack: { ownerId: OWNER } },
      data: { legacyLinkCheckedAt: expect.any(Date) as Date },
    });
    expect(prisma.task.updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.task.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['o1'] }, userId: { not: OWNER }, packItemId: null },
      data: { packItemId: 'i1', packItemVersion: 1 },
    });
    expect(prisma.taskPackItem.update).toHaveBeenCalledWith({
      where: { id: 'i1' },
      data: { sourceTaskId: 'src-a' },
    });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });
});
