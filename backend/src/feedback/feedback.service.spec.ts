import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { FeedbackService, MY_FEEDBACK_PATH } from './feedback.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { PushService } from '../push/push.service';

const AUTHOR_ID = 'author-1';

function setup(opts: { mutedAt?: Date | null; updated?: unknown } = {}) {
  const updated = opts.updated ?? {
    id: 'f1',
    message: 'Please add dark mode',
    user: { id: AUTHOR_ID },
  };
  const prisma = {
    user: {
      findUnique: jest
        .fn()
        .mockResolvedValue({ feedbackMutedAt: opts.mutedAt ?? null }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    feedback: {
      create: jest.fn().mockResolvedValue({ id: 'f1' }),
      findMany: jest.fn().mockResolvedValue([]),
      update: jest.fn().mockResolvedValue(updated),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      count: jest.fn().mockResolvedValue(1),
    },
  };
  const push = { notifyUser: jest.fn().mockResolvedValue(1) };
  const service = new FeedbackService(
    prisma as unknown as PrismaService,
    push as unknown as PushService,
  );
  return { service, prisma, push };
}

describe('FeedbackService', () => {
  it('refuses feedback from a muted user', async () => {
    const { service, prisma } = setup({ mutedAt: new Date() });
    await expect(
      service.create(AUTHOR_ID, { category: 'IDEA', message: 'hello there' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.feedback.create).not.toHaveBeenCalled();
  });

  it('lists only the caller own feedback', async () => {
    const { service, prisma } = setup();
    await service.listMine(AUTHOR_ID);
    const [args] = prisma.feedback.findMany.mock.calls[0] as [
      { where: unknown; select: { user?: unknown } },
    ];
    expect(args.where).toEqual({ userId: AUTHOR_ID });
    // Never expose author/moderator data to the author themselves.
    expect(args.select.user).toBeUndefined();
  });

  it('deleteMine only deletes feedback owned by the caller', async () => {
    const { service, prisma } = setup();
    await service.deleteMine(AUTHOR_ID, 'f1');
    expect(prisma.feedback.deleteMany).toHaveBeenCalledWith({
      where: { id: 'f1', userId: AUTHOR_ID },
    });
  });

  it('deleteMine on someone else feedback is a 404', async () => {
    const { service, prisma } = setup();
    prisma.feedback.deleteMany.mockResolvedValue({ count: 0 });
    await expect(service.deleteMine(AUTHOR_ID, 'other')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('updateMine only edits own, open and unanswered feedback', async () => {
    const { service, prisma } = setup();
    await service.updateMine(AUTHOR_ID, 'f1', { message: '  New text  ' });
    expect(prisma.feedback.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'f1',
        userId: AUTHOR_ID,
        isResolved: false,
        resolution: null,
        adminReply: null,
      },
      data: { message: 'New text' },
    });
  });

  it('updateMine is 404 for others and 409 once answered', async () => {
    const { service, prisma } = setup();
    prisma.feedback.updateMany.mockResolvedValue({ count: 0 });
    prisma.feedback.count.mockResolvedValueOnce(0);
    await expect(
      service.updateMine(AUTHOR_ID, 'other', { message: 'hello' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.feedback.count).toHaveBeenCalledWith({
      where: { id: 'other', userId: AUTHOR_ID },
    });
    prisma.feedback.count.mockResolvedValueOnce(1);
    await expect(
      service.updateMine(AUTHOR_ID, 'f1', { message: 'hello' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('reply stores the text, resolves when asked and notifies the author', async () => {
    const { service, prisma, push } = setup();
    await service.reply('f1', { message: '  Done!  ', resolve: true });
    const [{ data }] = prisma.feedback.update.mock.calls[0] as [
      { data: Record<string, unknown> },
    ];
    expect(data.adminReply).toBe('Done!');
    expect(data.isResolved).toBe(true);
    expect(data.resolution).toBe('DONE');
    expect(push.notifyUser).toHaveBeenCalledWith(
      AUTHOR_ID,
      'feedbackReplied',
      expect.objectContaining({ url: MY_FEEDBACK_PATH }),
    );
  });

  it('reject closes as REJECTED and keeps an empty reason out', async () => {
    const { service, prisma, push } = setup();
    await service.reject('f1', '   ');
    const [{ data }] = prisma.feedback.update.mock.calls[0] as [
      { data: Record<string, unknown> },
    ];
    expect(data.resolution).toBe('REJECTED');
    expect(data.isResolved).toBe(true);
    expect(data.adminReply).toBeUndefined();
    expect(push.notifyUser).toHaveBeenCalledWith(
      AUTHOR_ID,
      'feedbackRejected',
      expect.anything(),
    );
  });

  it('does not notify when the author account is gone', async () => {
    const { service, push } = setup({
      updated: { id: 'f1', message: 'x', user: null },
    });
    await service.reply('f1', { message: 'Thanks' });
    expect(push.notifyUser).not.toHaveBeenCalled();
  });

  it('maps a missing feedback to 404', async () => {
    const { service, prisma } = setup();
    prisma.feedback.update.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('missing', {
        code: 'P2025',
        clientVersion: 'test',
      }),
    );
    await expect(service.setResolved('nope', true)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('mute on an unknown user is a 404', async () => {
    const { service, prisma } = setup();
    prisma.user.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      service.setMuted('admin-1', 'ghost', true),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('an admin cannot mute themselves', async () => {
    const { service, prisma } = setup();
    await expect(
      service.setMuted('admin-1', 'admin-1', true),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.user.updateMany).not.toHaveBeenCalled();
  });

  it('an admin can mute another user', async () => {
    const { service, prisma } = setup();
    await expect(service.setMuted('admin-1', 'u2', true)).resolves.toEqual({
      userId: 'u2',
      muted: true,
    });
    expect(prisma.user.updateMany).toHaveBeenCalledTimes(1);
  });
});

describe('FeedbackService user reply', () => {
  type UpdateArgs = [{ data: Record<string, unknown> }];

  it('only answers own feedback that has an admin reply', async () => {
    const { service, prisma } = setup();
    const result = await service.replyAsAuthor(AUTHOR_ID, 'f1', {
      message: '  Thanks!  ',
    });
    const [{ where, data }] = prisma.feedback.updateMany.mock.calls[0] as [
      { where: unknown; data: { userReply: string; userRepliedAt: Date } },
    ];
    expect(where).toEqual({
      id: 'f1',
      userId: AUTHOR_ID,
      adminReply: { not: null },
    });
    expect(data.userReply).toBe('Thanks!');
    expect(data.userRepliedAt).toBeInstanceOf(Date);
    expect(result).toEqual({ id: 'f1', ...data });
  });

  it('is a 404 on someone else feedback', async () => {
    const { service, prisma } = setup();
    prisma.feedback.updateMany.mockResolvedValue({ count: 0 });
    prisma.feedback.count.mockResolvedValue(0);
    await expect(
      service.replyAsAuthor(AUTHOR_ID, 'other', { message: 'hi' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.feedback.count).toHaveBeenCalledWith({
      where: { id: 'other', userId: AUTHOR_ID },
    });
  });

  it('is a 409 while there is no admin reply', async () => {
    const { service, prisma } = setup();
    prisma.feedback.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      service.replyAsAuthor(AUTHOR_ID, 'f1', { message: 'hi' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('refuses a muted user', async () => {
    const { service, prisma } = setup({ mutedAt: new Date() });
    await expect(
      service.replyAsAuthor(AUTHOR_ID, 'f1', { message: 'hi' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.feedback.updateMany).not.toHaveBeenCalled();
  });

  it('a new admin reply clears the previous user reply', async () => {
    const { service, prisma } = setup();
    await service.reply('f1', { message: 'Second answer' });
    await service.reject('f1', 'Out of scope');
    const calls = prisma.feedback.update.mock.calls as UpdateArgs[];
    expect(calls).toHaveLength(2);
    for (const [{ data }] of calls) {
      expect(data).toMatchObject({ userReply: null, userRepliedAt: null });
    }
  });

  it('closing without a reason keeps the user reply', async () => {
    const { service, prisma } = setup();
    await service.reject('f1');
    await service.setResolved('f1', true);
    for (const [{ data }] of prisma.feedback.update.mock
      .calls as UpdateArgs[]) {
      expect(data).not.toHaveProperty('userReply');
    }
  });
});

describe('FeedbackService.listPage', () => {
  it('applies status, category, language and search on the server', async () => {
    const { service, prisma } = setup();
    prisma.feedback.count
      .mockResolvedValueOnce(3)
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(1);
    prisma.feedback.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ language: 'en' }, { language: 'pt' }]);

    const page = await service.listPage({
      status: 'closed',
      category: 'BUG',
      language: 'pt',
      q: ' crash ',
      skip: 25,
    });

    const [args] = prisma.feedback.findMany.mock.calls[0] as [
      { where: { OR: unknown[] }; skip: number },
    ];
    expect(args.where).toMatchObject({
      isResolved: true,
      category: 'BUG',
      language: 'pt',
    });
    expect(args.where.OR).toContainEqual({
      message: { contains: 'crash', mode: 'insensitive' },
    });
    expect(args.skip).toBe(25);
    expect(page).toEqual({
      total: 2,
      items: [],
      counts: { open: 3, closed: 2, answered: 1, all: 5 },
      languages: ['en', 'pt'],
    });
    expect(args.where.OR).toContainEqual({
      userReply: { contains: 'crash', mode: 'insensitive' },
    });
  });

  it('answered filter lists feedback with a user reply, open or closed', async () => {
    const { service, prisma } = setup();
    await service.listPage({ status: 'answered' });
    const [args] = prisma.feedback.findMany.mock.calls[0] as [
      { where: Record<string, unknown> },
    ];
    expect(args.where).toEqual({ userReply: { not: null } });
  });
});
