import { SOFT_DELETE_RETENTION_MS } from './soft-delete.constants';
import { SoftDeletePurgeService } from './soft-delete-purge.service';
import type { PrismaService } from '../prisma/prisma.service';

const remove = jest.fn();
jest.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ storage: { from: () => ({ remove }) } }),
}));

function build() {
  const prisma = {
    task: {
      findMany: jest.fn().mockResolvedValue([{ id: 't1' }]),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    taskAttachment: {
      findMany: jest.fn().mockResolvedValue([{ storagePath: 'a/b.pdf' }]),
    },
    notebookEntry: {
      findMany: jest.fn().mockResolvedValue([]),
      deleteMany: jest.fn(),
    },
  };
  const service = new SoftDeletePurgeService(
    prisma as unknown as PrismaService,
  );
  return { prisma, service };
}

describe('SoftDeletePurgeService', () => {
  beforeEach(() => remove.mockReset().mockResolvedValue({ error: null }));

  it('only takes rows older than the retention window', async () => {
    const { prisma, service } = build();
    const now = new Date('2026-11-28T12:00:00Z');
    await expect(service.purgeExpired(now)).resolves.toEqual({
      tasks: 1,
      notebookEntries: 0,
    });
    expect(prisma.task.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          deletedAt: { not: null },
          AND: [
            {
              deletedAt: {
                lt: new Date(now.getTime() - SOFT_DELETE_RETENTION_MS),
              },
            },
          ],
        },
      }),
    );
    expect(remove).toHaveBeenCalledWith(['a/b.pdf']);
  });

  it('keeps the rows when storage fails', async () => {
    const { prisma, service } = build();
    remove.mockResolvedValue({ error: new Error('storage down') });
    await service.purgeExpired();
    expect(prisma.task.deleteMany).not.toHaveBeenCalled();
  });
});
