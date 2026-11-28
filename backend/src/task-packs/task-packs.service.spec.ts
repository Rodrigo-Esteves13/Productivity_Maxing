import { BadRequestException, NotFoundException } from '@nestjs/common';
import { TaskPacksService } from './task-packs.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { TasksService } from '../tasks/tasks.service';

// TasksService -> TaskAttachmentsService pulls in file-type (pure ESM, jest
// does not load it) and the Supabase client; neither is used here.
jest.mock('file-type', () => ({ fileTypeFromBuffer: jest.fn() }));
jest.mock('@supabase/supabase-js', () => ({
  createClient: jest.fn(() => ({})),
}));

const D = new Date('2026-11-01T10:00:00.000Z');

function task(id: string, ownerId: string | null) {
  return {
    id,
    title: `T-${id}`,
    date: D,
    weightPercentage: 20,
    areaId: `area-${id}`,
    area: { name: 'Redes', ownerId },
    taskType: { key: 'ACADEMICO' },
    academicType: null,
  };
}

function setup() {
  const prisma = {
    taskPack: {
      count: jest.fn().mockResolvedValue(0),
      create: jest
        .fn()
        .mockImplementation(
          ({ data }: { data: { items: { create: unknown[] } } }) =>
            Promise.resolve({
              id: 'p1',
              name: 'n',
              code: 'c',
              importCount: 0,
              createdAt: D,
              _count: { items: data.items.create.length },
            }),
        ),
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn(),
    },
    task: {
      findMany: jest.fn(),
      update: jest.fn().mockResolvedValue({}),
    },
    area: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue({ id: 'ok' }),
    },
    // Per-user lock of replace mode (runWithUserTaskLock).
    $executeRaw: jest.fn().mockResolvedValue(0),
    $transaction: jest.fn(),
  };
  // The transaction runs the callback with the mock itself as tx; a throw
  // inside it rejects the transaction, as in Prisma (rollback).
  prisma.$transaction.mockImplementation(
    (fn: (tx: typeof prisma) => Promise<unknown>) => fn(prisma),
  );
  const tasks = {
    create: jest.fn().mockResolvedValue({ id: 'new-task' }),
    resolvePeriodId: jest.fn().mockResolvedValue('per-1'),
    bulkRemove: jest
      .fn()
      .mockImplementation((_u: string, ids: string[]) =>
        Promise.resolve({ count: ids.length }),
      ),
    bulkRemoveInTx: jest
      .fn()
      .mockImplementation((_tx: unknown, _u: string, ids: string[]) =>
        Promise.resolve({ count: ids.length, storagePaths: ['tasks/a.pdf'] }),
      ),
    removeAttachmentFiles: jest.fn().mockResolvedValue(undefined),
  };
  const service = new TaskPacksService(
    prisma as unknown as PrismaService,
    tasks as unknown as TasksService,
  );
  return { service, prisma, tasks };
}

describe('TaskPacksService', () => {
  it('only accepts tasks of the owner (foreign ids => 404)', async () => {
    const { service, prisma } = setup();
    prisma.task.findMany.mockResolvedValue([task('a', null)]);
    await expect(
      service.create('me', { name: 'x', taskIds: ['a', 'b'] }),
    ).rejects.toBeInstanceOf(NotFoundException);
    const findArgs = (
      prisma.task.findMany.mock.calls as [{ where: { userId: string } }][]
    )[0][0];
    expect(findArgs.where.userId).toBe('me');
  });

  it('stores areaId only for official Areas; personal ones get no id', async () => {
    const { service, prisma } = setup();
    prisma.task.findMany.mockResolvedValue([task('a', null), task('b', 'me')]);
    await service.create('me', { name: 'x', taskIds: ['a', 'b'] });
    const createArgs = (
      prisma.taskPack.create.mock.calls as [
        {
          data: {
            items: { create: { areaId: string | null; areaName: string }[] };
          };
        },
      ][]
    )[0][0];
    const items = createArgs.data.items.create;
    expect(items[0].areaId).toBe('area-a');
    expect(items[1].areaId).toBeNull();
    expect(items[1].areaName).toBe('Redes');
  });

  describe('import', () => {
    const pack = {
      id: 'p1',
      name: 'n',
      owner: { name: 'Ana' },
      items: [
        {
          id: 'i1',
          title: 'Teste 1',
          dueDate: D,
          weightPercentage: 30,
          areaId: 'official',
          areaName: 'Redes',
          taskType: 'ACADEMICO',
          academicType: 'TESTE',
        },
        {
          id: 'i2',
          title: 'Trabalho',
          dueDate: D,
          weightPercentage: 10,
          areaId: null,
          areaName: 'Minha',
          taskType: 'ACADEMICO',
          academicType: null,
        },
      ],
    };

    it('date/weight/type come from the pack and the official Area cannot be swapped', async () => {
      const { service, prisma, tasks } = setup();
      prisma.taskPack.findUnique.mockResolvedValue(pack);
      const res = await service.import('u2', 'code', {
        items: [{ itemId: 'i1', areaId: 'outra' }],
      });
      expect(res).toMatchObject({ created: 1, failed: 0 });
      expect(tasks.create).toHaveBeenCalledWith(
        'u2',
        expect.objectContaining({
          areaId: 'official',
          date: D.toISOString(),
          weightPercentage: 30,
          type: 'ACADEMICO',
          academicType: 'TESTE',
        }),
        expect.objectContaining({
          packItem: expect.objectContaining({ id: 'i1' }) as unknown,
          weightExcludeTaskIds: [],
        }),
      );
      // packItemId goes in the create itself: no extra update.
      expect(prisma.task.update).not.toHaveBeenCalled();
      expect(prisma.taskPack.update).toHaveBeenCalledTimes(1);
    });

    it('personal Area requires a choice; an item of another pack is ignored with an error', async () => {
      const { service, prisma, tasks } = setup();
      prisma.taskPack.findUnique.mockResolvedValue(pack);
      const res = await service.import('u2', 'code', {
        items: [{ itemId: 'i2' }, { itemId: 'nao-existe' }],
      });
      expect(res.created).toBe(0);
      expect(res.results.map((r) => r.ok)).toEqual([false, false]);
      expect(tasks.create).not.toHaveBeenCalled();
      expect(prisma.taskPack.update).not.toHaveBeenCalled();
    });

    it('a rule error (weight>100%) does not block the other tasks', async () => {
      const { service, prisma, tasks } = setup();
      prisma.taskPack.findUnique.mockResolvedValue(pack);
      tasks.create.mockRejectedValueOnce(
        new BadRequestException('Weight over 100%'),
      );
      const res = await service.import('u2', 'code', {
        items: [{ itemId: 'i1' }, { itemId: 'i2', areaId: 'mine' }],
      });
      expect(res).toMatchObject({ created: 1, failed: 1 });
      expect(res.results[0].error).toBe('Weight over 100%');
    });

    it('replace: deletes only the user tasks in the import courses, keeps graded ones and links them', async () => {
      const { service, prisma, tasks } = setup();
      prisma.taskPack.findUnique.mockResolvedValue(pack);
      prisma.task.findMany.mockResolvedValue([
        {
          id: 'velha',
          title: 'Outro',
          areaId: 'official',
          realGrade: null,
          progressStatus: 'ON_TRACK',
        },
        {
          id: 'feita',
          title: ' teste 1 ',
          areaId: 'official',
          realGrade: 15,
          progressStatus: 'COMPLETED',
        },
      ]);
      const res = await service.import('u2', 'code', {
        replaceExisting: true,
        items: [{ itemId: 'i1' }],
      });
      const where = (
        prisma.task.findMany.mock.calls as [{ where: unknown }][]
      )[0][0].where;
      expect(where).toEqual({
        userId: 'u2',
        periodId: 'per-1',
        areaId: { in: ['official'] },
      });
      expect(tasks.bulkRemoveInTx).toHaveBeenCalledWith(prisma, 'u2', [
        'velha',
      ]);
      expect(tasks.bulkRemove).not.toHaveBeenCalled();
      expect(tasks.create).not.toHaveBeenCalled();
      expect(prisma.task.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'feita', userId: 'u2' } }),
      );
      expect(res).toMatchObject({
        created: 0,
        kept: 1,
        replaced: 1,
        failed: 0,
      });
    });

    it('replace (B-27): all in one transaction with the user lock; attachments only removed after commit', async () => {
      const { service, prisma, tasks } = setup();
      prisma.taskPack.findUnique.mockResolvedValue(pack);
      prisma.task.findMany.mockResolvedValue([
        {
          id: 'velha',
          title: 'Outro',
          areaId: 'official',
          realGrade: null,
          progressStatus: 'ON_TRACK',
        },
      ]);
      await service.import('u2', 'code', {
        replaceExisting: true,
        items: [{ itemId: 'i1' }, { itemId: 'i2', areaId: 'mine' }],
      });
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
      // Both creates run inside the same transaction.
      for (const call of tasks.create.mock.calls as unknown[][]) {
        expect(call[2]).toMatchObject({ tx: prisma });
      }
      expect(tasks.removeAttachmentFiles).toHaveBeenCalledWith(['tasks/a.pdf']);
      expect(tasks.bulkRemoveInTx.mock.invocationCallOrder[0]).toBeLessThan(
        tasks.removeAttachmentFiles.mock.invocationCallOrder[0],
      );
    });

    it('replace (B-27): a partial failure rolls everything back and nothing is deleted', async () => {
      const { service, prisma, tasks } = setup();
      prisma.taskPack.findUnique.mockResolvedValue(pack);
      prisma.task.findMany.mockResolvedValue([
        {
          id: 'velha',
          title: 'Outro',
          areaId: 'official',
          realGrade: null,
          progressStatus: 'ON_TRACK',
        },
      ]);
      tasks.create
        .mockResolvedValueOnce({ id: 'nova' })
        .mockRejectedValueOnce(new BadRequestException('Weight over 100%'));
      const res = await service.import('u2', 'code', {
        replaceExisting: true,
        items: [{ itemId: 'i1' }, { itemId: 'i2', areaId: 'mine' }],
      });
      expect(tasks.bulkRemoveInTx).not.toHaveBeenCalled();
      expect(tasks.removeAttachmentFiles).not.toHaveBeenCalled();
      expect(prisma.taskPack.update).not.toHaveBeenCalled();
      expect(res).toMatchObject({
        created: 0,
        failed: 2,
        replaced: 0,
        kept: 0,
      });
      expect(res.results[0]).toMatchObject({ itemId: 'i1', ok: false });
      expect(res.results[0].error).toMatch(/nothing was replaced/);
      expect(res.results[1]).toEqual({
        itemId: 'i2',
        ok: false,
        error: 'Weight over 100%',
      });
    });

    it('replace: an internal error in create becomes a generic message', async () => {
      const { service, prisma, tasks } = setup();
      prisma.taskPack.findUnique.mockResolvedValue(pack);
      prisma.task.findMany.mockResolvedValue([]);
      tasks.create.mockRejectedValue(new Error('relation "Task" column x'));
      const res = await service.import('u2', 'code', {
        replaceExisting: true,
        items: [{ itemId: 'i1' }],
      });
      expect(res.results[0].error).toBe('Could not create this task.');
    });

    it('replace: if all creates fail, the old tasks are not deleted', async () => {
      const { service, prisma, tasks } = setup();
      prisma.taskPack.findUnique.mockResolvedValue(pack);
      prisma.task.findMany.mockResolvedValue([
        {
          id: 'velha',
          title: 'Outro',
          areaId: 'official',
          realGrade: null,
          progressStatus: 'ON_TRACK',
        },
      ]);
      tasks.create.mockRejectedValue(new BadRequestException('Boom'));
      const res = await service.import('u2', 'code', {
        replaceExisting: true,
        items: [{ itemId: 'i1' }],
      });
      expect(tasks.bulkRemoveInTx).not.toHaveBeenCalled();
      expect(res).toMatchObject({ created: 0, failed: 1, replaced: 0 });
    });

    it('replace: deletes the old ones only after the creates and excludes them from the weight limit', async () => {
      const { service, prisma, tasks } = setup();
      prisma.taskPack.findUnique.mockResolvedValue(pack);
      prisma.task.findMany.mockResolvedValue([
        {
          id: 'velha',
          title: 'Outro',
          areaId: 'official',
          realGrade: null,
          progressStatus: 'ON_TRACK',
        },
      ]);
      await service.import('u2', 'code', {
        replaceExisting: true,
        items: [{ itemId: 'i1' }],
      });
      expect(tasks.create).toHaveBeenCalledWith(
        'u2',
        expect.anything(),
        expect.objectContaining({ weightExcludeTaskIds: ['velha'] }),
      );
      expect(tasks.bulkRemoveInTx).toHaveBeenCalledWith(prisma, 'u2', [
        'velha',
      ]);
      expect(tasks.create.mock.invocationCallOrder[0]).toBeLessThan(
        tasks.bulkRemoveInTx.mock.invocationCallOrder[0],
      );
    });

    it('replace: a course without access deletes nothing', async () => {
      const { service, prisma, tasks } = setup();
      prisma.taskPack.findUnique.mockResolvedValue(pack);
      prisma.area.findFirst.mockResolvedValue(null);
      await service.import('u2', 'code', {
        replaceExisting: true,
        items: [{ itemId: 'i2', areaId: 'alheia' }],
      });
      expect(prisma.task.findMany).not.toHaveBeenCalled();
      expect(tasks.bulkRemoveInTx).not.toHaveBeenCalled();
    });

    it('without replace never deletes', async () => {
      const { service, prisma, tasks } = setup();
      prisma.taskPack.findUnique.mockResolvedValue(pack);
      await service.import('u2', 'code', { items: [{ itemId: 'i1' }] });
      expect(tasks.bulkRemove).not.toHaveBeenCalled();
      expect(tasks.bulkRemoveInTx).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('codigo inexistente => 404', async () => {
      const { service, prisma } = setup();
      prisma.taskPack.findUnique.mockResolvedValue(null);
      await expect(service.preview('u2', 'x')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('rename', () => {
    it('renames only for the owner (where includes ownerId) and returns the summary', async () => {
      const { service, prisma } = setup();
      prisma.taskPack.updateMany.mockResolvedValue({ count: 1 });
      prisma.taskPack.findFirst.mockResolvedValue({
        id: 'p1',
        name: 'Novo',
        code: 'c',
        importCount: 0,
        createdAt: D,
        _count: { items: 3 },
      });
      const out = await service.rename('me', 'p1', { name: 'Novo' });
      expect(prisma.taskPack.updateMany).toHaveBeenCalledWith({
        where: { id: 'p1', ownerId: 'me' },
        data: { name: 'Novo' },
      });
      expect(out.name).toBe('Novo');
      expect(out.itemCount).toBe(3);
    });

    it('pack of another user => 404 and nothing read', async () => {
      const { service, prisma } = setup();
      prisma.taskPack.updateMany.mockResolvedValue({ count: 0 });
      await expect(
        service.rename('intruso', 'p1', { name: 'X' }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.taskPack.findFirst).not.toHaveBeenCalled();
    });
  });
});
