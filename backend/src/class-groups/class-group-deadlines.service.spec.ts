import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ClassGroupRole } from '@prisma/client';
import { ClassGroupDeadlinesService } from './class-group-deadlines.service';

jest.mock('file-type', () => ({ fileTypeFromBuffer: jest.fn() }));

const CLASS_GROUP = { id: 't1', name: 'LEI 2', membersCanEditNotes: true };

function setup(role: ClassGroupRole = ClassGroupRole.MEMBER) {
  const prisma = {
    classGroupDeadline: {
      findFirst: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    classGroupDeadlineTask: { create: jest.fn() },
    task: { updateMany: jest.fn() },
  };
  const access = {
    requireMember: jest
      .fn()
      .mockResolvedValue({ role, classGroup: CLASS_GROUP }),
  };
  const tasks = {
    create: jest.fn(),
    applyLinkedDeadlineChange: jest.fn().mockResolvedValue(undefined),
  };
  const push = { notifyUser: jest.fn().mockResolvedValue(1) };
  const service = new ClassGroupDeadlinesService(
    prisma as never,
    access as never,
    tasks as never,
    push as never,
  );
  return { service, prisma, tasks, push };
}

describe('ClassGroupDeadlinesService', () => {
  it('moving the date updates every linked task and warns the others', async () => {
    const { service, prisma, push, tasks } = setup();
    prisma.classGroupDeadline.findFirst.mockResolvedValue({
      createdById: 'u1',
    });
    prisma.classGroupDeadline.findUniqueOrThrow.mockResolvedValue({
      dueAt: new Date('2026-11-10T09:00:00Z'),
    });
    const dueAt = new Date('2026-11-12T09:00:00Z');
    prisma.classGroupDeadline.update.mockResolvedValue({
      title: 'Midterm',
      subject: 'Redes',
      dueAt,
      weightPercentage: 40,
      tasks: [
        { taskId: 'k1', userId: 'u1' },
        { taskId: 'k2', userId: 'u2' },
      ],
    });

    await service.update('u1', 't1', 'd1', { dueAt: dueAt.toISOString() });

    // Goes through TasksService (per course weight, history), never direct updateMany.
    expect(prisma.task.updateMany).not.toHaveBeenCalled();
    expect(tasks.applyLinkedDeadlineChange).toHaveBeenCalledWith(['k1', 'k2'], {
      title: 'Midterm',
      date: dueAt,
    });
    expect(push.notifyUser).toHaveBeenCalledTimes(1);
    expect(push.notifyUser).toHaveBeenCalledWith(
      'u2',
      'classGroupDeadlineMoved',
      expect.any(Object),
    );
  });

  it('only who added it or the rep can edit', async () => {
    const { service, prisma } = setup();
    prisma.classGroupDeadline.findFirst.mockResolvedValue({
      createdById: 'other',
    });
    await expect(service.remove('u1', 't1', 'd1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );

    const rep = setup(ClassGroupRole.REPRESENTATIVE);
    rep.prisma.classGroupDeadline.findFirst.mockResolvedValue({
      createdById: 'other',
    });
    await rep.service.remove('u1', 't1', 'd1');
    expect(rep.prisma.classGroupDeadline.delete).toHaveBeenCalled();
  });

  it('adds without weight when the subject is already at 100%', async () => {
    const { service, prisma, tasks } = setup();
    prisma.classGroupDeadline.findFirst.mockResolvedValue({
      title: 'Midterm',
      dueAt: new Date('2026-11-12T09:00:00Z'),
      weightPercentage: 40,
      kind: 'FREQUENCIA',
      tasks: [],
    });
    tasks.create
      .mockRejectedValueOnce(new BadRequestException('over 100'))
      .mockResolvedValueOnce({ id: 'k9' });

    const result = await service.adopt('u1', 't1', 'd1', { areaId: 'a1' });

    expect(result).toEqual({ taskId: 'k9' });
    const [, second] = tasks.create.mock.calls[1] as [
      string,
      Record<string, unknown>,
    ];
    expect(second).not.toHaveProperty('weightPercentage');
    expect(prisma.classGroupDeadlineTask.create).toHaveBeenCalledWith({
      data: { deadlineId: 'd1', userId: 'u1', taskId: 'k9' },
    });
  });
});
