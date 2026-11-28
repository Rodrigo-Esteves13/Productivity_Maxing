import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { CreateAreaDto } from './dto/create-area.dto';
import { UpdateAreaDto } from './dto/update-area.dto';
import { PrismaService } from '../prisma/prisma.service';
import { SoftDeletePurgeService } from '../soft-delete/soft-delete-purge.service';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-user.interface';
import { accessibleAreaWhere } from './area-access';
import { isUniqueViolation } from '../common/prisma-errors';

import {
  ALL_PERIODS_QUERY_VALUE,
  AREA_IN_USE_CODE,
  MAX_PENDING_PROPOSALS_PER_USER,
  MAX_PRIVATE_AREAS_PER_USER,
} from './areas.constants';

const OFFICIAL_NAME_TAKEN_MESSAGE =
  'An official area with this name already exists.';

const AREA_INCLUDE = { defaultTaskType: { select: { key: true } } } as const;

type AreaRow = Prisma.AreaGetPayload<{ include: typeof AREA_INCLUDE }>;

@Injectable()
export class AreasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly purge: SoftDeletePurgeService,
  ) {}

  // Translates the "key" coming from the frontend (e.g. "ACADEMICO") into the real
  // DB id, same as resolveTypes() in tasks.service.ts - the same convention across
  // the app: the frontend never talks in TaskType UUIDs, only in stable keys.
  private async resolveDefaultTaskTypeId(
    key: string | null | undefined,
  ): Promise<string | null | undefined> {
    if (key === undefined) return undefined; // do not touch the field
    if (key === null) return null; // desassociar explicitamente

    const taskType = await this.prisma.taskType.findUnique({ where: { key } });
    if (!taskType || !taskType.isActive) {
      throw new BadRequestException(`Task type "${key}" invalid or inactive.`);
    }
    return taskType.id;
  }

  // Never returns ownerId (nor anyone's): the client only needs to know whether
  // the Area is official or theirs. The rejection reason only goes to the owner.
  private toResponse(area: AreaRow, viewerId: string) {
    const { defaultTaskType, ownerId, proposalReviewNote, ...rest } = area;
    const isMine = ownerId === viewerId;
    return {
      ...rest,
      defaultTaskType: defaultTaskType?.key ?? null,
      isOfficial: ownerId === null,
      isMine,
      proposalReviewNote: isMine ? proposalReviewNote : null,
    };
  }

  private isAdmin(user: AuthenticatedUser): boolean {
    return user.role === (Role.ADMIN as string);
  }

  /**
   * Loads an Area the user can MANAGE (edit/delete/propose):
   * - official: ADMIN only;
   * - private: owner only (the admin does NOT manage other people's private
   *   ones, only reviews proposals).
   * Private to another user = 404, same as "does not exist".
   */
  private async findManageableOrThrow(user: AuthenticatedUser, id: string) {
    const area = await this.prisma.area.findUnique({ where: { id } });
    if (!area) throw new NotFoundException('Area not found.');

    if (area.ownerId === null) {
      if (!this.isAdmin(user)) {
        throw new ForbiddenException(
          'Official areas can only be managed by administrators.',
        );
      }
      return area;
    }
    if (area.ownerId !== user.id)
      throw new NotFoundException('Area not found.');
    return area;
  }

  private async assertOfficialNameFree(name: string, exceptId?: string) {
    const clash = await this.prisma.area.findFirst({
      where: {
        ownerId: null,
        name: { equals: name.trim(), mode: 'insensitive' },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { id: true },
    });
    if (clash) {
      throw new ConflictException(OFFICIAL_NAME_TAKEN_MESSAGE);
    }
  }

  /**
   * B-31: the findFirst in assertOfficialNameFree does not catch two parallel
   * writes. With the partial unique index (lower(name) WHERE ownerId IS NULL)
   * the second one fails with P2002, which here becomes the same 409. Without the
   * index (before the migration) this is a plain pass-through.
   */
  private async mapOfficialNameClash<T>(write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(OFFICIAL_NAME_TAKEN_MESSAGE);
      }
      throw error;
    }
  }

  // --- Criar ---

  /** Any authenticated user: creates a PRIVATE Area of their own. */
  async create(userId: string, dto: CreateAreaDto) {
    const count = await this.prisma.area.count({ where: { ownerId: userId } });
    if (count >= MAX_PRIVATE_AREAS_PER_USER) {
      throw new BadRequestException(
        `You can have at most ${MAX_PRIVATE_AREAS_PER_USER} personal areas.`,
      );
    }
    const { defaultTaskType, name, ...rest } = dto;
    const defaultTaskTypeId =
      await this.resolveDefaultTaskTypeId(defaultTaskType);

    const area = await this.prisma.area.create({
      data: {
        ...rest,
        name: name.trim(),
        defaultTaskTypeId: defaultTaskTypeId ?? null,
        ownerId: userId,
      },
      include: AREA_INCLUDE,
    });
    return this.toResponse(area, userId);
  }

  /** ADMIN only (enforced in the controller): creates an OFFICIAL Area. */
  async createOfficial(adminId: string, dto: CreateAreaDto) {
    const { defaultTaskType, name, ...rest } = dto;
    await this.assertOfficialNameFree(name);
    const defaultTaskTypeId =
      await this.resolveDefaultTaskTypeId(defaultTaskType);

    const area = await this.mapOfficialNameClash(() =>
      this.prisma.area.create({
        data: {
          ...rest,
          name: name.trim(),
          defaultTaskTypeId: defaultTaskTypeId ?? null,
          ownerId: null,
        },
        include: AREA_INCLUDE,
      }),
    );
    return this.toResponse(area, adminId);
  }

  // --- Ler ---

  // periodId never filters the catalogue (a course can be real and current even
  // without any task yet). When a concrete periodId comes in, each Area is only
  // ANNOTATED with usedInPeriod - the Notebook uses this to group/sort, never to
  // hide. Returns the official ones + the private ones OF THE USER.
  async findAll(userId: string, periodId?: string, includeHidden = false) {
    const [areas, hiddenRows] = await Promise.all([
      this.prisma.area.findMany({
        where: accessibleAreaWhere(userId),
        include: AREA_INCLUDE,
        orderBy: [{ name: 'asc' }],
      }),
      this.prisma.areaHidden.findMany({
        where: { userId },
        select: { areaId: true },
      }),
    ]);
    const hidden = new Set(hiddenRows.map((h) => h.areaId));

    // A disabled Area disappears from the selectors - EXCEPT if the user already
    // uses it (tasks or notes), otherwise those tasks would show a blank Area.
    let inUse = new Set<string>();
    if (!includeHidden && hidden.size > 0) {
      const ids = [...hidden];
      const [taskRows, noteRows] = await Promise.all([
        this.prisma.task.findMany({
          where: { userId, areaId: { in: ids } },
          select: { areaId: true },
          distinct: ['areaId'],
        }),
        this.prisma.notebookEntry.findMany({
          where: { userId, areaId: { in: ids } },
          select: { areaId: true },
          distinct: ['areaId'],
        }),
      ]);
      inUse = new Set([...taskRows, ...noteRows].map((r) => r.areaId));
    }

    const responses = areas
      .filter((a) => includeHidden || !hidden.has(a.id) || inUse.has(a.id))
      .map((a) => ({
        ...this.toResponse(a, userId),
        isHidden: hidden.has(a.id),
      }));

    if (!periodId || periodId === ALL_PERIODS_QUERY_VALUE) return responses;

    const usedAreaIds = new Set(
      (
        await this.prisma.task.findMany({
          where: { userId, periodId },
          select: { areaId: true },
          distinct: ['areaId'],
        })
      ).map((t) => t.areaId),
    );
    return responses.map((a) => ({
      ...a,
      usedInPeriod: usedAreaIds.has(a.id),
    }));
  }

  async findOne(userId: string, id: string) {
    const area = await this.prisma.area.findFirst({
      where: { id, ...accessibleAreaWhere(userId) },
      include: AREA_INCLUDE,
    });
    return area ? this.toResponse(area, userId) : null;
  }

  // --- Editar / apagar ---

  async update(user: AuthenticatedUser, id: string, dto: UpdateAreaDto) {
    const existing = await this.findManageableOrThrow(user, id);

    // While the admin may be reviewing, the content does not change underneath
    // them (otherwise something different from what was read would be approved).
    if (existing.proposalStatus === 'PENDING') {
      throw new ConflictException(
        'This area is waiting for review. Withdraw the proposal to edit it.',
      );
    }

    const { defaultTaskType, name, ...rest } = dto;
    if (name !== undefined && existing.ownerId === null) {
      await this.assertOfficialNameFree(name, id);
    }
    const defaultTaskTypeId =
      await this.resolveDefaultTaskTypeId(defaultTaskType);

    const area = await this.mapOfficialNameClash(() =>
      this.prisma.area.update({
        where: { id },
        data: {
          ...rest,
          ...(name !== undefined ? { name: name.trim() } : {}),
          ...(defaultTaskTypeId !== undefined ? { defaultTaskTypeId } : {}),
        },
        include: AREA_INCLUDE,
      }),
    );
    return this.toResponse(area, user.id);
  }

  async remove(user: AuthenticatedUser, id: string): Promise<void> {
    await this.findManageableOrThrow(user, id);

    // Task.area is Restrict: without this, the delete would blow up with a Prisma
    // FK error (500). NotebookEntry and GradeComponent are onDelete: Cascade
    // (schema.prisma): deleting the Area would silently delete the notebook notes
    // and the grade components/entries. We count all three without a user filter
    // (on an official Area they count those of ALL users) and refuse with 409 and
    // a stable code that the frontend translates, with the numbers.
    const [tasks, notebookEntries, gradeComponents] = await Promise.all([
      this.prisma.task.count({ where: { areaId: id } }),
      this.prisma.notebookEntry.count({ where: { areaId: id } }),
      this.prisma.gradeComponent.count({ where: { areaId: id } }),
    ]);
    if (tasks + notebookEntries + gradeComponents > 0) {
      throw new ConflictException({
        code: AREA_IN_USE_CODE,
        message:
          'This area still has tasks, notebook notes or grade components. Move or delete them first.',
        counts: { tasks, notebookEntries, gradeComponents },
      });
    }
    // Deleted rows still waiting for "Undo" point to the Area: remove them for
    // good first (Task.area is Restrict, and a cascade would orphan note files).
    await this.purge.purgeTasks({ areaId: id });
    await this.purge.purgeNotebookEntries({ areaId: id });
    await this.prisma.area.delete({ where: { id } });
  }

  // - Disable/enable official Areas (per user) ---

  /** Enables/disables ONE official Area for this user only. */
  async setHidden(userId: string, areaId: string, hidden: boolean) {
    const area = await this.prisma.area.findFirst({
      where: { id: areaId, ownerId: null },
      select: { id: true },
    });
    // Official only: personal ones get deleted, and another user's does not even exist here.
    if (!area) throw new NotFoundException('Official area not found.');

    if (hidden) {
      await this.prisma.areaHidden.upsert({
        where: { userId_areaId: { userId, areaId } },
        create: { userId, areaId },
        update: {},
      });
    } else {
      await this.prisma.areaHidden.deleteMany({ where: { userId, areaId } });
    }
    return { areaId, isHidden: hidden };
  }

  /** Enables/disables ALL official ones at once. */
  async setAllOfficialHidden(userId: string, hidden: boolean) {
    if (hidden) {
      const official = await this.prisma.area.findMany({
        where: { ownerId: null },
        select: { id: true },
      });
      await this.prisma.areaHidden.createMany({
        data: official.map((a) => ({ userId, areaId: a.id })),
        skipDuplicates: true,
      });
    } else {
      await this.prisma.areaHidden.deleteMany({ where: { userId } });
    }
    return { isHidden: hidden };
  }

  // - Officialization proposal ---

  async propose(userId: string, id: string) {
    const area = await this.prisma.area.findFirst({
      where: { id, ownerId: userId },
    });
    // Official or of another user: all "not found".
    if (!area) throw new NotFoundException('Area not found.');
    if (area.proposalStatus === 'PENDING') {
      throw new ConflictException('This area was already proposed.');
    }

    const pending = await this.prisma.area.count({
      where: { ownerId: userId, proposalStatus: 'PENDING' },
    });
    if (pending >= MAX_PENDING_PROPOSALS_PER_USER) {
      throw new BadRequestException(
        `You can have at most ${MAX_PENDING_PROPOSALS_PER_USER} proposals waiting for review.`,
      );
    }

    // updateMany with the condition in the WHERE: two simultaneous clicks do not
    // create two inconsistent states.
    const result = await this.prisma.area.updateMany({
      where: {
        id,
        ownerId: userId,
        proposalStatus: { in: ['NONE', 'REJECTED'] },
      },
      data: {
        proposalStatus: 'PENDING',
        proposedAt: new Date(),
        proposalReviewNote: null,
      },
    });
    if (result.count === 0) {
      throw new ConflictException('This area was already proposed.');
    }
    return this.reloadFor(userId, id);
  }

  async withdraw(userId: string, id: string) {
    const result = await this.prisma.area.updateMany({
      where: { id, ownerId: userId, proposalStatus: 'PENDING' },
      data: { proposalStatus: 'NONE', proposedAt: null },
    });
    if (result.count === 0) {
      throw new NotFoundException('No pending proposal for this area.');
    }
    return this.reloadFor(userId, id);
  }

  /** ADMIN: proposal queue, oldest first. */
  async listProposals() {
    const rows = await this.prisma.area.findMany({
      where: { ownerId: { not: null }, proposalStatus: 'PENDING' },
      include: {
        ...AREA_INCLUDE,
        // Only the name of the proposer - the admin needs nothing more than this to
        // decide, and a user's email should not travel around in lists.
        owner: { select: { name: true } },
      },
      orderBy: { proposedAt: 'asc' },
    });
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      colorHex: r.colorHex,
      credits: r.credits,
      defaultTaskType: r.defaultTaskType?.key ?? null,
      proposedAt: r.proposedAt,
      proposedBy: r.owner?.name ?? null,
    }));
  }

  /** ADMIN: aprova - a Area passa a oficial (ownerId = null). */
  async approve(adminId: string, id: string) {
    const area = await this.prisma.area.findFirst({
      where: { id, ownerId: { not: null }, proposalStatus: 'PENDING' },
    });
    if (!area) throw new NotFoundException('Proposal not found.');
    await this.assertOfficialNameFree(area.name);

    // Condition repeated in the WHERE: if the owner withdrew the proposal (or
    // another admin decided) between the findFirst and here, nothing is approved.
    const result = await this.mapOfficialNameClash(() =>
      this.prisma.area.updateMany({
        where: { id, ownerId: { not: null }, proposalStatus: 'PENDING' },
        data: {
          ownerId: null,
          proposalStatus: 'NONE',
          proposedAt: null,
          proposalReviewNote: null,
        },
      }),
    );
    if (result.count === 0) throw new NotFoundException('Proposal not found.');
    return this.reloadFor(adminId, id);
  }

  /** ADMIN: reject - stays private to the owner, with the reason (optional). */
  async reject(id: string, note?: string) {
    const result = await this.prisma.area.updateMany({
      where: { id, ownerId: { not: null }, proposalStatus: 'PENDING' },
      data: {
        proposalStatus: 'REJECTED',
        proposedAt: null,
        proposalReviewNote: note?.trim() || null,
      },
    });
    if (result.count === 0) throw new NotFoundException('Proposal not found.');
    return { id, proposalStatus: 'REJECTED' as const };
  }

  private async reloadFor(viewerId: string, id: string) {
    const area = await this.prisma.area.findUniqueOrThrow({
      where: { id },
      include: AREA_INCLUDE,
    });
    return this.toResponse(area, viewerId);
  }
}
