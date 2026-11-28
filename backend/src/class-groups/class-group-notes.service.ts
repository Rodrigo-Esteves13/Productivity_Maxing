import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  ClassGroupAccessService,
  ClassGroupMembership,
} from './class-group-access.service';
import {
  CreateClassGroupNoteDto,
  SaveClassGroupNoteDto,
} from './dto/class-group.dto';
import {
  MAX_NOTES_PER_CLASS_GROUP,
  SEARCH_RESULTS_LIMIT,
} from './class-groups.constants';

const NOTE_SELECT = {
  id: true,
  title: true,
  content: true,
  version: true,
  createdById: true,
  updatedAt: true,
  updatedBy: { select: { name: true } },
} satisfies Prisma.ClassGroupNoteSelect;

type NoteRow = Prisma.ClassGroupNoteGetPayload<{ select: typeof NOTE_SELECT }>;

function toView({ updatedBy, updatedAt, ...note }: NoteRow) {
  return {
    ...note,
    updatedAt: updatedAt.toISOString(),
    updatedByName: updatedBy?.name ?? null,
  };
}

@Injectable()
export class ClassGroupNotesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ClassGroupAccessService,
  ) {}

  async list(userId: string, classGroupId: string) {
    await this.access.requireMember(userId, classGroupId);
    const notes = await this.prisma.classGroupNote.findMany({
      where: { classGroupId },
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        title: true,
        updatedAt: true,
        updatedBy: { select: { name: true } },
      },
    });
    return notes.map(({ updatedBy, updatedAt, ...note }) => ({
      ...note,
      updatedAt: updatedAt.toISOString(),
      updatedByName: updatedBy?.name ?? null,
    }));
  }

  // Global search (Ctrl+K): notes of the class groups the user is a member of.
  async search(userId: string, query: string) {
    const q = query.trim();
    if (!q) return [];
    const notes = await this.prisma.classGroupNote.findMany({
      where: {
        classGroup: { members: { some: { userId } } },
        OR: [
          { title: { contains: q, mode: 'insensitive' } },
          { content: { contains: q, mode: 'insensitive' } },
        ],
      },
      orderBy: { updatedAt: 'desc' },
      take: SEARCH_RESULTS_LIMIT,
      select: {
        id: true,
        title: true,
        classGroupId: true,
        classGroup: { select: { name: true } },
      },
    });
    return notes.map(({ classGroup, ...note }) => ({
      ...note,
      classGroupName: classGroup.name,
    }));
  }

  async get(userId: string, classGroupId: string, noteId: string) {
    await this.access.requireMember(userId, classGroupId);
    return toView(await this.findOrThrow(classGroupId, noteId));
  }

  async create(
    userId: string,
    classGroupId: string,
    dto: CreateClassGroupNoteDto,
  ) {
    const membership = await this.access.requireMember(userId, classGroupId);
    this.assertCanEdit(membership);
    const count = await this.prisma.classGroupNote.count({
      where: { classGroupId },
    });
    if (count >= MAX_NOTES_PER_CLASS_GROUP) {
      throw new BadRequestException(
        `A class can have at most ${MAX_NOTES_PER_CLASS_GROUP} notes.`,
      );
    }
    const note = await this.prisma.classGroupNote.create({
      data: {
        classGroupId,
        title: dto.title,
        content: dto.content ?? '',
        version: 1,
        createdById: userId,
        updatedById: userId,
      },
      select: NOTE_SELECT,
    });
    return toView(note);
  }

  // Optimistic concurrency, same as the Pad: only saves over the version the
  // client had; otherwise 409 with the current note.
  async save(
    userId: string,
    classGroupId: string,
    noteId: string,
    dto: SaveClassGroupNoteDto,
  ) {
    const membership = await this.access.requireMember(userId, classGroupId);
    this.assertCanEdit(membership);
    const { count } = await this.prisma.classGroupNote.updateMany({
      where: { id: noteId, classGroupId, version: dto.baseVersion },
      data: {
        title: dto.title,
        content: dto.content,
        version: { increment: 1 },
        updatedById: userId,
      },
    });
    const current = toView(await this.findOrThrow(classGroupId, noteId));
    if (count === 0) {
      throw new ConflictException({
        message: 'This note was changed by someone else.',
        current,
      });
    }
    return current;
  }

  async remove(userId: string, classGroupId: string, noteId: string) {
    const membership = await this.access.requireMember(userId, classGroupId);
    const note = await this.findOrThrow(classGroupId, noteId);
    this.access.assertRepresentativeOrAuthor(
      membership,
      userId,
      note.createdById,
    );
    await this.prisma.classGroupNote.delete({ where: { id: note.id } });
    return { deleted: true };
  }

  private assertCanEdit(membership: ClassGroupMembership): void {
    if (!this.access.canEditNotes(membership)) {
      throw new ForbiddenException(
        'Only the class representative can edit notes in this class.',
      );
    }
  }

  private async findOrThrow(classGroupId: string, noteId: string) {
    const note = await this.prisma.classGroupNote.findFirst({
      where: { id: noteId, classGroupId },
      select: NOTE_SELECT,
    });
    if (!note) throw new NotFoundException('Note not found.');
    return note;
  }
}
