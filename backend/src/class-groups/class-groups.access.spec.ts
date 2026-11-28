// file-type is pure ESM and jest does not load it; it is not used here.
jest.mock('file-type', () => ({ fileTypeFromBuffer: jest.fn() }));

import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ClassGroupRole } from '@prisma/client';
import { ClassGroupAccessService } from './class-group-access.service';
import { ClassGroupNotesService } from './class-group-notes.service';
import { ClassGroupsService } from './class-groups.service';
import type { ClassGroupFilesService } from './class-group-files.service';
import type { PrismaService } from '../prisma/prisma.service';

const membership = (role: ClassGroupRole, membersCanEditNotes = true) => ({
  role,
  classGroup: { id: 't1', name: 'ClassGroup', membersCanEditNotes },
});

const setup = () => {
  const prisma = {
    classGroupMember: {
      findUnique: jest.fn().mockResolvedValue(null),
      count: jest.fn().mockResolvedValue(0),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    classGroupLinkedArea: { deleteMany: jest.fn() },
    classGroupPack: { deleteMany: jest.fn() },
    classGroupNote: {
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn(),
      findFirst: jest.fn().mockResolvedValue(null),
      delete: jest.fn(),
    },
    classGroup: { delete: jest.fn() },
    $transaction: jest
      .fn()
      .mockResolvedValue([{ count: 0 }, { count: 0 }, { count: 1 }]),
  };
  const access = new ClassGroupAccessService(
    prisma as unknown as PrismaService,
  );
  const notes = new ClassGroupNotesService(
    prisma as unknown as PrismaService,
    access,
  );
  const files = { removeAllFor: jest.fn() };
  const classGroups = new ClassGroupsService(
    prisma as unknown as PrismaService,
    access,
    files as unknown as ClassGroupFilesService,
  );
  return { prisma, access, notes, classGroups, files };
};

describe('Class access', () => {
  it('a non-member gets 404, never the class', async () => {
    const { access } = setup();
    await expect(access.requireMember('u1', 't1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('a member cannot do representative-only actions', async () => {
    const { access, prisma } = setup();
    prisma.classGroupMember.findUnique.mockResolvedValue(
      membership(ClassGroupRole.MEMBER),
    );
    await expect(
      access.requireRepresentative('u1', 't1'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('members cannot create notes when the class representative turned editing off', async () => {
    const { notes, prisma } = setup();
    prisma.classGroupMember.findUnique.mockResolvedValue(
      membership(ClassGroupRole.MEMBER, false),
    );
    await expect(
      notes.create('u1', 't1', { title: 'Resumo' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.classGroupNote.create).not.toHaveBeenCalled();
  });

  it('a member cannot delete a note written by someone else', async () => {
    const { notes, prisma } = setup();
    prisma.classGroupMember.findUnique.mockResolvedValue(
      membership(ClassGroupRole.MEMBER),
    );
    prisma.classGroupNote.findFirst.mockResolvedValue({
      id: 'n1',
      createdById: 'u2',
      updatedAt: new Date(),
      updatedBy: null,
    });
    await expect(notes.remove('u1', 't1', 'n1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(prisma.classGroupNote.delete).not.toHaveBeenCalled();
  });

  it('notes of another class are a 404', async () => {
    const { notes, prisma } = setup();
    prisma.classGroupMember.findUnique.mockResolvedValue(
      membership(ClassGroupRole.REPRESENTATIVE),
    );
    await expect(notes.get('u1', 't1', 'n-other')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.classGroupNote.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'n-other', classGroupId: 't1' } }),
    );
  });
});

describe('Leaving a class', () => {
  it('the class representative must hand over the role before leaving', async () => {
    const { classGroups, prisma } = setup();
    prisma.classGroupMember.findUnique.mockResolvedValue(
      membership(ClassGroupRole.REPRESENTATIVE),
    );
    prisma.classGroupMember.count.mockResolvedValue(3);
    await expect(classGroups.leave('u1', 't1')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('the last member leaving deletes the class and its files', async () => {
    const { classGroups, prisma, files } = setup();
    prisma.classGroupMember.findUnique.mockResolvedValue(
      membership(ClassGroupRole.REPRESENTATIVE),
    );
    prisma.classGroupMember.count.mockResolvedValue(0);
    await expect(classGroups.leave('u1', 't1')).resolves.toEqual({
      left: true,
      deleted: true,
    });
    expect(files.removeAllFor).toHaveBeenCalledWith('t1');
    expect(prisma.classGroup.delete).toHaveBeenCalledWith({
      where: { id: 't1' },
    });
  });
});
