import { ConflictException, NotFoundException } from '@nestjs/common';
import { FriendCodeRequestsService } from './friend-code-requests.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { SocialService } from './social.service';

function setup(o: { pending?: boolean; recent?: number; claim?: number } = {}) {
  const prisma = {
    friendCodeChangeRequest: {
      findFirst: jest
        .fn()
        .mockResolvedValue(o.pending ? { id: 'r1', userId: 'u1' } : null),
      count: jest.fn().mockResolvedValue(o.recent ?? 0),
      create: jest.fn().mockResolvedValue({
        status: 'PENDING',
        adminNote: null,
        createdAt: new Date(),
      }),
      updateMany: jest.fn().mockResolvedValue({ count: o.claim ?? 1 }),
    },
  };
  const social = { rotateFriendCode: jest.fn().mockResolvedValue('new') };
  const service = new FriendCodeRequestsService(
    prisma as unknown as PrismaService,
    social as unknown as SocialService,
  );
  return { service, prisma, social };
}

describe('FriendCodeRequestsService', () => {
  it('creates a pending request', async () => {
    const { service, prisma } = setup();
    const res = await service.create('u1', 'Recebi spam no meu codigo');
    expect(res.status).toBe('PENDING');
    expect(prisma.friendCodeChangeRequest.create).toHaveBeenCalled();
  });

  it('only one pending request at a time', async () => {
    const { service } = setup({ pending: true });
    await expect(
      service.create('u1', 'Outro motivo valido'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('request limit within 30 days', async () => {
    const { service } = setup({ recent: 3 });
    await expect(
      service.create('u1', 'Mais um motivo valido'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('approving rotates the code of the requester', async () => {
    const { service, social } = setup({ pending: true });
    const res = await service.decide('admin', 'r1', true);
    expect(res.status).toBe('APPROVED');
    expect(social.rotateFriendCode).toHaveBeenCalledWith('u1');
  });

  it('rejecting does not rotate the code', async () => {
    const { service, social } = setup({ pending: true });
    const res = await service.decide('admin', 'r1', false, 'No clear reason');
    expect(res.status).toBe('REJECTED');
    expect(social.rotateFriendCode).not.toHaveBeenCalled();
  });

  it('two admins at the same time: only one decides', async () => {
    const { service, social } = setup({ pending: true, claim: 0 });
    await expect(service.decide('admin', 'r1', true)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(social.rotateFriendCode).not.toHaveBeenCalled();
  });

  it('missing or already decided request: 404', async () => {
    const { service } = setup({ pending: false });
    await expect(service.decide('admin', 'r1', true)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
