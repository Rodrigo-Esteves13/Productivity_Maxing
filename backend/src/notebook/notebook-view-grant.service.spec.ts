import { BadRequestException, NotFoundException } from '@nestjs/common';

import { NotebookViewGrantService } from './notebook-view-grant.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { PushService } from '../push/push.service';
import type { SocialService } from '../social/social.service';
import type { NotebookService } from './notebook.service';

// `file-type` e so ESM e o Jest (CommonJS) nao a consegue carregar. Estes
// testes nunca chegam a validar ficheiros, por isso basta um stub.
jest.mock('file-type', () => ({ fileTypeFromBuffer: jest.fn() }));

type Mock = jest.Mock;

function setup(opts: { friends?: boolean; grant?: unknown } = {}) {
  const prisma = {
    notebookViewGrant: {
      findUnique: jest.fn().mockResolvedValue(opts.grant ?? null),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      deleteMany: jest.fn(),
    },
    notebookEntry: {
      groupBy: jest
        .fn()
        .mockResolvedValue([{ areaId: 'a1', _count: { _all: 2 } }]),
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    area: {
      findMany: jest
        .fn()
        .mockResolvedValue([{ id: 'a1', name: 'Redes', colorHex: null }]),
    },
    user: { findUnique: jest.fn().mockResolvedValue({ name: 'Ana' }) },
  };
  const social = {
    areFriends: jest.fn().mockResolvedValue(opts.friends ?? true),
  };
  const service = new NotebookViewGrantService(
    prisma as unknown as PrismaService,
    social as unknown as SocialService,
    {} as unknown as NotebookService,
    {
      notifyUser: jest.fn(),
      notifyUserOnce: jest.fn(),
    } as unknown as PushService,
  );
  return { service, prisma, social };
}

const approved = { status: 'APPROVED', areaIds: ['a1'] };

describe('NotebookViewGrantService', () => {
  it('only friends can request (404 otherwise)', async () => {
    const { service, prisma } = setup({ friends: false });
    await expect(service.request('me', 'x')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.notebookViewGrant.create).not.toHaveBeenCalled();
  });

  it('a denied request is shown as pending and not repeated', async () => {
    const { service, prisma } = setup({ grant: { status: 'DENIED' } });
    await expect(service.request('me', 'x')).resolves.toEqual({
      status: 'PENDING',
    });
    expect(prisma.notebookViewGrant.create).not.toHaveBeenCalled();
  });

  it('approving needs subjects that belong to the owner', async () => {
    const { service, prisma } = setup();
    prisma.notebookViewGrant.findFirst.mockResolvedValue({
      id: 'g',
      viewerId: 'v',
      status: 'PENDING',
    });
    await expect(service.decide('me', 'g', true, [])).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      service.decide('me', 'g', true, ['not-mine']),
    ).rejects.toBeInstanceOf(BadRequestException);
    await service.decide('me', 'g', true, ['a1']);
    expect(prisma.notebookViewGrant.update).toHaveBeenCalledTimes(1);
  });

  it('only the owner decides (404 for others)', async () => {
    const { service, prisma } = setup();
    prisma.notebookViewGrant.findFirst.mockResolvedValue(null);
    await expect(
      service.decide('intruder', 'g', false, undefined),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('reading is blocked without an approved grant or once no longer friends', async () => {
    await expect(setup().service.listFor('v', 'o')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      setup({ grant: { status: 'PENDING', areaIds: [] } }).service.listFor(
        'v',
        'o',
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      setup({ grant: approved, friends: false }).service.listFor('v', 'o'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('only non-private entries of the approved subjects are queried', async () => {
    const { service, prisma } = setup({ grant: approved });
    await service.listFor('v', 'o');
    const args = (prisma.notebookEntry.findMany as Mock).mock.calls as [
      { where: unknown },
    ][];
    expect(args[0][0].where).toEqual({
      userId: 'o',
      areaId: { in: ['a1'] },
      privateFromFriends: false,
    });
  });

  it('a private entry is a 404 for friends', async () => {
    const { service, prisma } = setup({ grant: approved });
    await expect(service.getEntryFor('v', 'o', 'e1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    const args = (prisma.notebookEntry.findFirst as Mock).mock.calls as [
      { where: { privateFromFriends?: boolean } },
    ][];
    expect(args[0][0].where.privateFromFriends).toBe(false);
  });

  it('an entry outside the approved subjects is a 404', async () => {
    const { service } = setup({ grant: approved });
    await expect(service.getEntryFor('v', 'o', 'e1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('quem pediu nao consegue apagar uma recusa', async () => {
    const { service, prisma } = setup();
    (prisma.notebookViewGrant.deleteMany as Mock).mockResolvedValue({
      count: 0,
    });
    await expect(service.remove('viewer', 'g1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    const where = (
      (prisma.notebookViewGrant.deleteMany as Mock).mock.calls as [
        { where: { OR: unknown[] } },
      ][]
    )[0][0].where;
    expect(where.OR).toContainEqual({
      viewerId: 'viewer',
      status: { not: 'DENIED' },
    });
  });
});

describe('NotebookViewGrantService.listFor pagination', () => {
  const row = (id: string) => ({
    id,
    title: id,
    entryType: 'CLASS',
    classNumber: 1,
    date: new Date('2026-03-01T00:00:00Z'),
    areaId: 'a1',
    area: { name: 'Redes', colorHex: null },
  });
  const scope = {
    userId: 'o',
    areaId: { in: ['a1'] },
    privateFromFriends: false,
  };
  const findArgs = (prisma: { notebookEntry: { findMany: Mock } }) =>
    (
      prisma.notebookEntry.findMany.mock.calls as [
        { take: number; skip?: number; cursor?: unknown; where: unknown },
      ][]
    )[0][0];

  it('without paging params keeps the old response shape', async () => {
    const { service, prisma } = setup({ grant: approved });
    const result = await service.listFor('v', 'o');
    expect(Object.keys(result).sort()).toEqual(['entries', 'ownerName']);
    expect(findArgs(prisma).take).toBe(300);
    expect(prisma.notebookEntry.groupBy).not.toHaveBeenCalled();
  });

  it('returns a page with cursor, total and every readable subject', async () => {
    const { service, prisma } = setup({ grant: approved });
    prisma.notebookEntry.findMany.mockResolvedValue([row('e1'), row('e2')]);
    const result = await service.listFor('v', 'o', {
      paginated: true,
      limit: 1,
    });
    expect(result.entries.map((e) => e.id)).toEqual(['e1']);
    expect(result.nextCursor).toBe('e1');
    expect(result.total).toBe(2);
    expect(result.areas).toEqual([{ areaId: 'a1', areaName: 'Redes' }]);
    expect(findArgs(prisma)).toMatchObject({ take: 2, where: scope });
    expect(prisma.notebookEntry.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ where: scope }),
    );
  });

  it('checks the cursor inside the granted scope before using it', async () => {
    const { service, prisma } = setup({ grant: approved });
    prisma.notebookEntry.findFirst.mockResolvedValue({ id: 'e1' });
    await service.listFor('v', 'o', { cursor: 'e1' });
    expect(prisma.notebookEntry.findFirst).toHaveBeenCalledWith({
      where: { ...scope, id: 'e1' },
      select: { id: true },
    });
    expect(findArgs(prisma)).toMatchObject({ skip: 1, cursor: { id: 'e1' } });
  });

  it('rejects a cursor outside the granted scope', async () => {
    const { service, prisma } = setup({ grant: approved });
    await expect(
      service.listFor('v', 'o', { cursor: 'foreign' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.notebookEntry.findMany).not.toHaveBeenCalled();
  });

  it('a later page without the grant is a 404', async () => {
    const { service, prisma } = setup({ grant: approved, friends: false });
    await expect(
      service.listFor('v', 'o', { cursor: 'e1' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.notebookEntry.findFirst).not.toHaveBeenCalled();
    expect(prisma.notebookEntry.findMany).not.toHaveBeenCalled();
  });
});
