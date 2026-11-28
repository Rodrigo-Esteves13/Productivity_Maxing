import { ClassGroupRole } from '@prisma/client';
import { releaseClassGroupsOfDeletedUser } from './class-group-account-cleanup.util';
import type { PrismaService } from '../prisma/prisma.service';

const setup = (
  memberships: { classGroupId: string; role: ClassGroupRole }[],
  successor: { id: string } | null,
) => {
  const remove = jest.fn().mockResolvedValue({ error: null });
  const prisma = {
    classGroupMember: {
      findMany: jest.fn().mockResolvedValue(memberships),
      findFirst: jest.fn().mockResolvedValue(successor),
      update: jest.fn(),
    },
    classGroupFile: {
      findMany: jest
        .fn()
        .mockResolvedValue([{ storagePath: 'turmas/t1/a.pdf' }]),
    },
    classGroup: { delete: jest.fn() },
  };
  const storage = { storage: { from: jest.fn(() => ({ remove })) } };
  const run = () =>
    releaseClassGroupsOfDeletedUser(
      prisma as unknown as PrismaService,
      storage as never,
      'u1',
    );
  return { prisma, remove, run };
};

describe('releaseClassGroupsOfDeletedUser', () => {
  it('deletes a class (and its files) when the user was its only member', async () => {
    const { prisma, remove, run } = setup(
      [{ classGroupId: 't1', role: ClassGroupRole.REPRESENTATIVE }],
      null,
    );
    await run();
    expect(remove).toHaveBeenCalledWith(['turmas/t1/a.pdf']);
    expect(prisma.classGroup.delete).toHaveBeenCalledWith({ where: { id: 't1' } });
  });

  it('hands the class representative role to the oldest other member', async () => {
    const { prisma, run } = setup(
      [{ classGroupId: 't1', role: ClassGroupRole.REPRESENTATIVE }],
      { id: 'm2' },
    );
    await run();
    expect(prisma.classGroupMember.update).toHaveBeenCalledWith({
      where: { id: 'm2' },
      data: { role: ClassGroupRole.REPRESENTATIVE },
    });
    expect(prisma.classGroup.delete).not.toHaveBeenCalled();
  });

  it('leaves the class alone when a regular member deletes their account', async () => {
    const { prisma, run } = setup([{ classGroupId: 't1', role: ClassGroupRole.MEMBER }], {
      id: 'm2',
    });
    await run();
    expect(prisma.classGroupMember.update).not.toHaveBeenCalled();
    expect(prisma.classGroup.delete).not.toHaveBeenCalled();
  });

  it('stops before deleting the class when the storage fails', async () => {
    const { prisma, remove, run } = setup(
      [{ classGroupId: 't1', role: ClassGroupRole.REPRESENTATIVE }],
      null,
    );
    remove.mockResolvedValue({ error: new Error('storage down') });
    await expect(run()).rejects.toThrow('storage down');
    expect(prisma.classGroup.delete).not.toHaveBeenCalled();
  });
});
