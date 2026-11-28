import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';
import type { SaveTaskTemplateDto } from './dto/task-template.dto';
import { MAX_TASK_TEMPLATES_PER_USER } from './task-templates.constants';
import { TaskTemplatesService } from './task-templates.service';

const DATA: SaveTaskTemplateDto['data'] = {
  fields: { title: 'Lab' },
  checklist: '',
  recurrence: { frequency: '', interval: '1' },
};

const FULL = Array.from({ length: MAX_TASK_TEMPLATES_PER_USER }, (_, i) => ({
  id: `t${i}`,
  name: `n${i}`,
}));

function setup(owned: { id: string; name: string }[] = []) {
  const taskTemplate = {
    findMany: jest.fn().mockResolvedValue(owned),
    create: jest.fn().mockResolvedValue({ id: 'new' }),
    update: jest.fn().mockResolvedValue({ id: 't1' }),
    deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
  };
  const tx = { taskTemplate, $executeRaw: jest.fn().mockResolvedValue(1) };
  const prisma = {
    ...tx,
    $transaction: jest.fn((work: (client: typeof tx) => unknown) => work(tx)),
  };
  const service = new TaskTemplatesService(prisma as unknown as PrismaService);
  return { service, taskTemplate, tx };
}

describe('TaskTemplatesService', () => {
  it('lists only the owner templates', async () => {
    const { service, taskTemplate } = setup();
    await service.list('me');
    expect(taskTemplate.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'me' } }),
    );
  });

  it('creates for the owner under the user lock', async () => {
    const { service, taskTemplate, tx } = setup();
    await service.save('me', { name: 'Lab', data: DATA });
    expect(tx.$executeRaw).toHaveBeenCalled();
    expect(taskTemplate.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'me' } }),
    );
    expect(taskTemplate.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { userId: 'me', name: 'Lab', data: DATA },
      }),
    );
  });

  it('never overwrites a taken name (any case) without overwrite', async () => {
    const { service, taskTemplate } = setup([{ id: 't1', name: 'lab' }]);
    await expect(
      service.save('me', { name: 'LAB', data: DATA }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(taskTemplate.update).not.toHaveBeenCalled();
    expect(taskTemplate.create).not.toHaveBeenCalled();
  });

  it('replaces the owned template when overwrite is set, even when full', async () => {
    const { service, taskTemplate } = setup(FULL);
    await service.save('me', { name: 'N0', data: DATA, overwrite: true });
    expect(taskTemplate.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 't0', userId: 'me' },
        data: { name: 'N0', data: DATA },
      }),
    );
  });

  it('rejects a new template above the per-user cap', async () => {
    const { service, taskTemplate } = setup(FULL);
    await expect(
      service.save('me', { name: 'other', data: DATA }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(taskTemplate.create).not.toHaveBeenCalled();
  });

  it('renaming a template of someone else is a 404', async () => {
    const { service, taskTemplate } = setup([{ id: 't1', name: 'Mine' }]);
    await expect(service.rename('me', 'theirs', 'x')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(taskTemplate.update).not.toHaveBeenCalled();
  });

  it('renaming to the name of another template is a 409', async () => {
    const { service, taskTemplate } = setup([
      { id: 't1', name: 'One' },
      { id: 't2', name: 'Two' },
    ]);
    await expect(service.rename('me', 't1', 'two')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(taskTemplate.update).not.toHaveBeenCalled();
  });

  it('allows changing only the case of the own name', async () => {
    const { service, taskTemplate } = setup([{ id: 't1', name: 'one' }]);
    await service.rename('me', 't1', 'One');
    expect(taskTemplate.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 't1', userId: 'me' },
        data: { name: 'One' },
      }),
    );
  });

  it('deletes scoped to the owner and 404s otherwise', async () => {
    const { service, taskTemplate } = setup();
    await service.remove('me', 't1');
    expect(taskTemplate.deleteMany).toHaveBeenCalledWith({
      where: { id: 't1', userId: 'me' },
    });
    taskTemplate.deleteMany.mockResolvedValue({ count: 0 });
    await expect(service.remove('me', 'theirs')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
