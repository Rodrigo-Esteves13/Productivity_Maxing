import { BadRequestException, NotFoundException } from '@nestjs/common';
import { SocialService } from './social.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { PushService } from '../push/push.service';

type Mock = jest.Mock;
interface PrismaMock {
  user: { findUnique: Mock; update: Mock };
  friendship: {
    findFirst: Mock;
    count: Mock;
    create: Mock;
    updateMany: Mock;
    deleteMany: Mock;
    findMany: Mock;
  };
  userBlock: {
    findFirst: Mock;
    findMany: Mock;
    upsert: Mock;
    deleteMany: Mock;
  };
  $transaction: Mock;
}

const build = (): { svc: SocialService; db: PrismaMock } => {
  const db: PrismaMock = {
    user: { findUnique: jest.fn(), update: jest.fn() },
    friendship: {
      findFirst: jest.fn(),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn(),
      updateMany: jest.fn(),
      deleteMany: jest.fn(),
      findMany: jest.fn(),
    },
    userBlock: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      upsert: jest.fn(),
      deleteMany: jest.fn(),
    },
    $transaction: jest.fn().mockResolvedValue([]),
  };
  return {
    svc: new SocialService(
      db as unknown as PrismaService,
      { notifyUser: jest.fn() } as unknown as PushService,
    ),
    db,
  };
};

describe('SocialService', () => {
  it('unknown code and banned user look the same (404)', async () => {
    const { svc, db } = build();
    db.user.findUnique.mockResolvedValue(null);
    await expect(svc.sendRequest('me', 'nope')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    db.user.findUnique.mockResolvedValue({ id: 'x', status: 'BANNED' });
    await expect(svc.sendRequest('me', 'code')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('a block in either direction hides the user (404)', async () => {
    const { svc, db } = build();
    db.user.findUnique.mockResolvedValue({ id: 'x', status: 'ACTIVE' });
    db.userBlock.findFirst.mockResolvedValue({ blockerId: 'x' });
    await expect(svc.sendRequest('me', 'code')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(db.friendship.create).not.toHaveBeenCalled();
  });

  it('cannot add yourself', async () => {
    const { svc, db } = build();
    db.user.findUnique.mockResolvedValue({ id: 'me', status: 'ACTIVE' });
    await expect(svc.sendRequest('me', 'code')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('creates a pending request', async () => {
    const { svc, db } = build();
    db.user.findUnique.mockResolvedValue({ id: 'x', status: 'ACTIVE' });
    db.userBlock.findFirst.mockResolvedValue(null);
    db.friendship.findFirst.mockResolvedValue(null);
    await expect(svc.sendRequest('me', 'code')).resolves.toEqual({
      status: 'PENDING',
    });
    expect(db.friendship.create).toHaveBeenCalledWith({
      data: { requesterId: 'me', addresseeId: 'x' },
    });
  });

  it('requesting someone who already asked you accepts', async () => {
    const { svc, db } = build();
    db.user.findUnique.mockResolvedValue({ id: 'x', status: 'ACTIVE' });
    db.userBlock.findFirst.mockResolvedValue(null);
    db.friendship.findFirst.mockResolvedValue({
      id: 'f1',
      requesterId: 'x',
      addresseeId: 'me',
      status: 'PENDING',
    });
    db.friendship.updateMany.mockResolvedValue({ count: 1 });
    await expect(svc.sendRequest('me', 'code')).resolves.toEqual({
      status: 'ACCEPTED',
    });
  });

  it('only the addressee can accept', async () => {
    const { svc, db } = build();
    db.friendship.updateMany.mockResolvedValue({ count: 0 });
    await expect(svc.accept('me', 'f1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    const args = (
      db.friendship.updateMany.mock.calls as [{ where: unknown }][]
    )[0][0];
    expect(args.where).toEqual({
      id: 'f1',
      addresseeId: 'me',
      status: 'PENDING',
    });
  });

  it('remove only touches your own friendships', async () => {
    const { svc, db } = build();
    db.friendship.deleteMany.mockResolvedValue({ count: 0 });
    await expect(svc.remove('me', 'f1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('blocking removes the friendship and records the block atomically', async () => {
    const { svc, db } = build();
    db.user.findUnique.mockResolvedValue({ id: 'x' });
    await svc.block('me', 'x');
    expect(db.$transaction).toHaveBeenCalled();
  });
});

describe('SocialService.pendingCounts', () => {
  it('counts only what waits for this user and adds it up', async () => {
    const db = {
      friendship: { count: jest.fn().mockResolvedValue(2) },
      notebookShareAccessRequest: { count: jest.fn().mockResolvedValue(1) },
      notebookViewGrant: { count: jest.fn().mockResolvedValue(3) },
    };
    const svc = new SocialService(
      db as unknown as PrismaService,
      { notifyUser: jest.fn() } as unknown as PushService,
    );

    await expect(svc.pendingCounts('me')).resolves.toEqual({
      friendRequests: 2,
      noteInvitations: 1,
      notesRequests: 3,
      total: 6,
    });
    expect(db.friendship.count).toHaveBeenCalledWith({
      where: { addresseeId: 'me', status: 'PENDING' },
    });
    expect(db.notebookShareAccessRequest.count).toHaveBeenCalledWith({
      where: {
        requestingUserId: 'me',
        status: 'PENDING',
        invitedByOwner: true,
      },
    });
    expect(db.notebookViewGrant.count).toHaveBeenCalledWith({
      where: { ownerId: 'me', status: 'PENDING' },
    });
  });
});

describe('SocialService.sendRequestToClassmate', () => {
  const withClassGroup = (members: number) => {
    const built = build();
    const db = built.db as PrismaMock & { classGroupMember: { count: Mock } };
    db.classGroupMember = { count: jest.fn().mockResolvedValue(members) };
    db.user.findUnique.mockResolvedValue({ status: 'ACTIVE' });
    db.userBlock.findFirst.mockResolvedValue(null);
    db.friendship.findFirst.mockResolvedValue(null);
    return { svc: built.svc, db };
  };

  it('sends the request when both are in the class', async () => {
    const { svc, db } = withClassGroup(2);
    await expect(
      svc.sendRequestToClassmate('me', 't1', 'mate'),
    ).resolves.toEqual({ status: 'PENDING' });
    expect(db.friendship.create).toHaveBeenCalledWith({
      data: { requesterId: 'me', addresseeId: 'mate' },
    });
  });

  it('is a 404 when they do not share the class', async () => {
    const { svc, db } = withClassGroup(1);
    await expect(
      svc.sendRequestToClassmate('me', 't1', 'stranger'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(db.friendship.create).not.toHaveBeenCalled();
  });
});
