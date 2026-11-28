import { NotFoundException } from '@nestjs/common';
import { NotebookService } from './notebook.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { PushService } from '../push/push.service';

jest.mock('file-type', () => ({ fileTypeFromBuffer: jest.fn() }));
jest.mock('@supabase/supabase-js', () => ({
  createClient: jest.fn(() => ({})),
}));

function setup({ owned = true, areaOk = true } = {}) {
  process.env.SUPABASE_URL ??= 'http://localhost:54321';
  process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'test-key';
  const entry = { id: 'e1', areaId: 'old', photos: [], attachments: [] };
  const prisma = {
    area: {
      findFirst: jest.fn().mockResolvedValue(areaOk ? { id: 'new' } : null),
    },
    notebookEntry: {
      findFirst: jest.fn().mockResolvedValue(owned ? entry : null),
      update: jest.fn().mockResolvedValue({ ...entry, areaId: 'new' }),
    },
  };
  const service = new NotebookService(
    prisma as unknown as PrismaService,
    {} as PushService,
  );
  return { service, prisma };
}

describe('NotebookService.move', () => {
  it('entry of another user: 404 and nothing changes', async () => {
    const { service, prisma } = setup({ owned: false });
    await expect(service.move('intruso', 'e1', 'new')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.notebookEntry.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'e1', userId: 'intruso' } }),
    );
    expect(prisma.notebookEntry.update).not.toHaveBeenCalled();
  });

  it('course without access: refuses without writing', async () => {
    const { service, prisma } = setup({ areaOk: false });
    await expect(service.move('u1', 'e1', 'alheia')).rejects.toThrow();
    expect(prisma.notebookEntry.update).not.toHaveBeenCalled();
  });

  it('changes the course, detaches the timetable class and filters by owner', async () => {
    const { service, prisma } = setup();
    const moved = await service.move('u1', 'e1', 'new');
    expect(moved.areaId).toBe('new');
    expect(prisma.notebookEntry.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'e1', userId: 'u1' },
        data: { areaId: 'new', classOccurrenceId: null },
      }),
    );
  });

  it('same course writes nothing', async () => {
    const { service, prisma } = setup();
    await service.move('u1', 'e1', 'old');
    expect(prisma.notebookEntry.update).not.toHaveBeenCalled();
  });
});
