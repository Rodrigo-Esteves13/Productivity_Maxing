import {
  BadRequestException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import type {
  DateCertainty,
  Effort,
  Prisma,
  TaskPackItem,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { TasksService } from '../tasks/tasks.service';
import { runWithUserTaskLock } from '../tasks/user-lock.util';
import {
  accessibleAreaWhere,
  assertAreaAccessible,
} from '../areas/area-access';
import type { CreateTaskDto } from '../tasks/dto/create-task.dto';
import {
  CreateTaskPackDto,
  ImportTaskPackDto,
  RenameTaskPackDto,
} from './dto/task-pack.dto';
import { MAX_PACKS_PER_USER } from './task-packs.constants';
import { findOwnPackSources, packItemFromTask } from './task-pack-source';

export interface TaskPackSummary {
  id: string;
  name: string;
  code: string;
  itemCount: number;
  importCount: number;
  createdAt: string;
}

export interface TaskPackPreviewItem {
  id: string;
  title: string;
  date: string;
  weightPercentage: number | null;
  areaName: string;
  /** Fixed official Area (same for everyone); null = the importer chooses. */
  fixedAreaId: string | null;
  /** Suggestion for personal areas: Area of the importer with the same name. */
  suggestedAreaId: string | null;
  taskType: string;
  effort: Effort | null;
  dateCertainty: DateCertainty;
  /** Day the task opens (cannot be started yet); null = already open. */
  availableFrom: string | null;
  isBlocked: boolean;
  /** Submission before the presentation (`date`); null = single phase. */
  submissionDate: string | null;
  /** The importer already has a task with this title and date. */
  alreadyHave: boolean;
}

export interface TaskPackPreview {
  name: string;
  ownerName: string;
  items: TaskPackPreviewItem[];
}

export interface ImportItemResult {
  itemId: string;
  ok: boolean;
  error?: string;
}

export interface ImportTaskPackResult {
  created: number;
  failed: number;
  /** Replace mode: tasks deleted before importing. */
  replaced: number;
  /** Replace mode: graded/completed tasks kept and linked to the pack. */
  kept: number;
  results: ImportItemResult[];
}

interface ResolvedItem {
  item: TaskPackItem;
  areaId: string;
}

interface ReplacePlan {
  toDelete: string[];
  keptByItem: Map<string, string>;
}

interface ImportOutcome {
  results: ImportItemResult[];
  replaced: number;
  kept: number;
}

// Replace mode is all or nothing: the items that did not fail get this
// message, the one that failed gets the real reason.
const REPLACE_ABORTED_MESSAGE =
  'Not imported: another task in this pack failed, so nothing was replaced.';
const IMPORT_GENERIC_ERROR = 'Could not create this task.';

// Thrown inside the replace mode transaction to roll it back.
class ReplaceAbortedError extends Error {
  constructor(
    readonly itemId: string,
    readonly reason: string,
  ) {
    super(reason);
  }
}

// Business rule messages (weight>100%, invalid area...) are safe;
// internal errors become a generic message.
function importErrorMessage(error: unknown): string {
  return error instanceof HttpException && error.getStatus() < 500
    ? error.message
    : IMPORT_GENERIC_ERROR;
}

// Date, weight, title, type, effort and date certainty ALWAYS come from the item.
function packItemTaskDto(
  item: TaskPackItem,
  areaId: string,
  periodId: string,
): CreateTaskDto {
  return {
    areaId,
    periodId,
    title: item.title,
    date: item.dueDate.toISOString(),
    type: item.taskType,
    academicType: item.academicType ?? undefined,
    weightPercentage: item.weightPercentage ?? undefined,
    difficulty: 'MEDIUM',
    effort: item.effort,
    dateCertainty: item.dateCertainty,
    availableFrom: item.availableFrom?.toISOString() ?? null,
    isBlocked: item.isBlocked,
    submissionDate: item.submissionDate?.toISOString() ?? null,
  };
}

const COMPLETED_STATUS = 'COMPLETED';
const titleKey = (areaId: string, title: string) =>
  `${areaId}|${title.trim().toLowerCase()}`;

// Short but unguessable code (96 bits). Never derived from ids/names.
const newCode = () => randomBytes(12).toString('base64url');

@Injectable()
export class TaskPacksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tasksService: TasksService,
  ) {}

  async create(
    ownerId: string,
    dto: CreateTaskPackDto,
  ): Promise<TaskPackSummary> {
    const count = await this.prisma.taskPack.count({ where: { ownerId } });
    if (count >= MAX_PACKS_PER_USER) {
      throw new BadRequestException(
        `You can have at most ${MAX_PACKS_PER_USER} task packs.`,
      );
    }

    const tasks = await findOwnPackSources(this.prisma, ownerId, dto.taskIds);
    const byId = new Map(tasks.map((t) => [t.id, t]));

    const pack = await this.prisma.taskPack.create({
      data: {
        ownerId,
        name: dto.name,
        code: newCode(),
        items: {
          create: dto.taskIds.map((id, position) =>
            packItemFromTask(byId.get(id)!, position),
          ),
        },
      },
      include: { _count: { select: { items: true } } },
    });
    return this.toSummary(pack);
  }

  async list(ownerId: string): Promise<TaskPackSummary[]> {
    const packs = await this.prisma.taskPack.findMany({
      where: { ownerId },
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { items: true } } },
    });
    return packs.map((p) => this.toSummary(p));
  }

  // Name only: the shared code and the items stay the same.
  async rename(
    ownerId: string,
    id: string,
    dto: RenameTaskPackDto,
  ): Promise<TaskPackSummary> {
    const { count } = await this.prisma.taskPack.updateMany({
      where: { id, ownerId },
      data: { name: dto.name },
    });
    if (count === 0) throw new NotFoundException('Task pack not found.');
    const pack = await this.prisma.taskPack.findFirst({
      where: { id, ownerId },
      include: { _count: { select: { items: true } } },
    });
    if (!pack) throw new NotFoundException('Task pack not found.');
    return this.toSummary(pack);
  }

  async remove(ownerId: string, id: string): Promise<void> {
    const { count } = await this.prisma.taskPack.deleteMany({
      where: { id, ownerId },
    });
    if (count === 0) throw new NotFoundException('Task pack not found.');
  }

  async preview(userId: string, code: string): Promise<TaskPackPreview> {
    const pack = await this.findByCodeOrThrow(code);
    const [areas, existing] = await Promise.all([
      this.prisma.area.findMany({
        where: accessibleAreaWhere(userId),
        select: { id: true, name: true },
      }),
      this.prisma.task.findMany({
        where: { userId, title: { in: pack.items.map((i) => i.title) } },
        select: { title: true, date: true },
      }),
    ]);
    const areaByName = new Map(areas.map((a) => [a.name.toLowerCase(), a.id]));
    const haveKey = (title: string, date: Date) =>
      `${title}|${date.toISOString()}`;
    const have = new Set(existing.map((t) => haveKey(t.title, t.date)));

    return {
      name: pack.name,
      ownerName: pack.owner.name ?? '',
      items: pack.items.map((i) => ({
        id: i.id,
        title: i.title,
        date: i.dueDate.toISOString(),
        weightPercentage: i.weightPercentage,
        areaName: i.areaName,
        fixedAreaId: i.areaId,
        suggestedAreaId:
          i.areaId ?? areaByName.get(i.areaName.toLowerCase()) ?? null,
        taskType: i.taskType,
        effort: i.effort,
        dateCertainty: i.dateCertainty,
        availableFrom: i.availableFrom?.toISOString() ?? null,
        isBlocked: i.isBlocked,
        submissionDate: i.submissionDate?.toISOString() ?? null,
        alreadyHave: have.has(haveKey(i.title, i.dueDate)),
      })),
    };
  }

  /**
   * Creates the chosen tasks in the importer account, ONE by one and through the
   * same usual TasksService.create (Area ownership, 100% weight limit,
   * period...). Date, weight, title, type, effort and date certainty ALWAYS come
   * from the pack, never from the request; the client only provides the item, the Area
   * (if personal) and the period.
   */
  async import(
    userId: string,
    code: string,
    dto: ImportTaskPackDto,
  ): Promise<ImportTaskPackResult> {
    const pack = await this.findByCodeOrThrow(code);
    const itemsById = new Map(pack.items.map((i) => [i.id, i]));
    const seen = new Set<string>();
    const results: ImportItemResult[] = [];
    const resolved: ResolvedItem[] = [];

    for (const requested of dto.items) {
      if (seen.has(requested.itemId)) continue;
      seen.add(requested.itemId);

      const item = itemsById.get(requested.itemId);
      if (!item) {
        results.push({
          itemId: requested.itemId,
          ok: false,
          error: 'Item is not part of this pack.',
        });
        continue;
      }
      const areaId = item.areaId ?? requested.areaId;
      if (!areaId) {
        results.push({
          itemId: item.id,
          ok: false,
          error: 'Pick a subject for this task.',
        });
        continue;
      }

      resolved.push({ item, areaId });
    }

    const periodId = await this.tasksService.resolvePeriodId(
      userId,
      dto.periodId,
    );
    const outcome = dto.replaceExisting
      ? await this.importReplacing(userId, periodId, resolved)
      : await this.importAdding(userId, periodId, resolved);
    results.push(...outcome.results);

    const ok = results.filter((r) => r.ok).length;
    if (ok > 0) {
      await this.prisma.taskPack.update({
        where: { id: pack.id },
        data: { importCount: { increment: 1 } },
      });
    }
    return {
      created: ok - outcome.kept,
      failed: results.length - ok,
      replaced: outcome.replaced,
      kept: outcome.kept,
      results,
    };
  }

  /** Normal mode: each task is independent, a failure does not stop the others. */
  private async importAdding(
    userId: string,
    periodId: string,
    resolved: ResolvedItem[],
  ): Promise<ImportOutcome> {
    const results: ImportItemResult[] = [];
    for (const { item, areaId } of resolved) {
      try {
        // packItem links the task to the item to receive the owner updates
        // (always with an authorization request, see TaskPackSyncService).
        await this.tasksService.create(
          userId,
          packItemTaskDto(item, areaId, periodId),
          {
            packItem: { id: item.id, version: item.version },
            weightExcludeTaskIds: [],
          },
        );
        results.push({ itemId: item.id, ok: true });
      } catch (error) {
        results.push({
          itemId: item.id,
          ok: false,
          error: importErrorMessage(error),
        });
      }
    }
    return { results, replaced: 0, kept: 0 };
  }

  /**
   * Replace mode (B-27): all or nothing, in a single transaction with the user's
   * task write lock. Creates, linking of the kept tasks and
   * deletion of the old ones commit together; at the first failing item the
   * transaction rolls back and the user keeps exactly what they had. The
   * attachments of deleted tasks only leave storage after the commit.
   */
  private async importReplacing(
    userId: string,
    periodId: string,
    resolved: ResolvedItem[],
  ): Promise<ImportOutcome> {
    const plan = await this.planReplace(userId, periodId, resolved);
    try {
      const removed = await runWithUserTaskLock(
        this.prisma,
        userId,
        async (tx) => {
          for (const { item, areaId } of resolved) {
            await this.replaceItemInTx(tx, userId, periodId, plan, {
              item,
              areaId,
            });
          }
          return plan.toDelete.length > 0
            ? this.tasksService.bulkRemoveInTx(tx, userId, plan.toDelete)
            : { count: 0, storagePaths: [] as string[] };
        },
      );
      await this.tasksService.removeAttachmentFiles(removed.storagePaths);
      return {
        results: resolved.map(({ item }) => ({ itemId: item.id, ok: true })),
        replaced: removed.count,
        kept: plan.keptByItem.size,
      };
    } catch (error) {
      if (!(error instanceof ReplaceAbortedError)) throw error;
      // Rollback feito: nenhum item ficou importado.
      return {
        results: resolved.map(({ item }) => ({
          itemId: item.id,
          ok: false,
          error:
            item.id === error.itemId ? error.reason : REPLACE_ABORTED_MESSAGE,
        })),
        replaced: 0,
        kept: 0,
      };
    }
  }

  private async replaceItemInTx(
    tx: Prisma.TransactionClient,
    userId: string,
    periodId: string,
    plan: ReplacePlan,
    { item, areaId }: ResolvedItem,
  ): Promise<void> {
    try {
      const keptTaskId = plan.keptByItem.get(item.id);
      if (keptTaskId) {
        // The graded task stays as is, it only starts following the pack.
        await tx.task.update({
          where: { id: keptTaskId, userId },
          data: { packItemId: item.id, packItemVersion: item.version },
        });
        return;
      }
      await this.tasksService.create(
        userId,
        packItemTaskDto(item, areaId, periodId),
        {
          tx,
          packItem: { id: item.id, version: item.version },
          weightExcludeTaskIds: plan.toDelete,
        },
      );
    } catch (error) {
      throw new ReplaceAbortedError(item.id, importErrorMessage(error));
    }
  }

  /**
   * Replace mode: decides which user tasks, in the period and courses that
   * the import will fill, go away so the pack can take their place (the 100%
   * weight limit ignores them). Does NOT delete: the caller deletes after the creates. Graded or completed tasks are
   * history and stay; if the title matches an item, they become that pack
   * task instead of a copy being created.
   *
   * Courses the user has no access to are excluded before deleting: those items
   * would fail on create and nothing that will not be replaced gets deleted.
   */
  private async planReplace(
    userId: string,
    periodId: string,
    resolved: ResolvedItem[],
  ): Promise<ReplacePlan> {
    const areaIds: string[] = [];
    for (const areaId of new Set(resolved.map((r) => r.areaId))) {
      try {
        await assertAreaAccessible(this.prisma, userId, areaId);
        areaIds.push(areaId);
      } catch {
        // left out: the corresponding item fails on create with the right message
      }
    }
    if (areaIds.length === 0) return { toDelete: [], keptByItem: new Map() };

    const existing = await this.prisma.task.findMany({
      where: { userId, periodId, areaId: { in: areaIds } },
      select: {
        id: true,
        title: true,
        areaId: true,
        realGrade: true,
        progressStatus: true,
      },
    });
    const isHistory = (t: (typeof existing)[number]) =>
      t.realGrade !== null || t.progressStatus === COMPLETED_STATUS;

    const keptByTitle = new Map<string, string>();
    for (const task of existing.filter(isHistory)) {
      keptByTitle.set(titleKey(task.areaId, task.title), task.id);
    }
    const keptByItem = new Map<string, string>();
    const usedKept = new Set<string>();
    for (const { item, areaId } of resolved) {
      const taskId = keptByTitle.get(titleKey(areaId, item.title));
      if (taskId && !usedKept.has(taskId)) {
        keptByItem.set(item.id, taskId);
        usedKept.add(taskId);
      }
    }

    const toDelete = existing.filter((t) => !isHistory(t)).map((t) => t.id);
    return { toDelete, keptByItem };
  }

  private async findByCodeOrThrow(code: string) {
    const pack = await this.prisma.taskPack.findUnique({
      where: { code },
      include: {
        owner: { select: { name: true } },
        items: { orderBy: { position: 'asc' } },
      },
    });
    if (!pack) {
      throw new NotFoundException(
        'This task pack link is invalid or was removed.',
      );
    }
    return pack;
  }

  private toSummary(pack: {
    id: string;
    name: string;
    code: string;
    importCount: number;
    createdAt: Date;
    _count: { items: number };
  }): TaskPackSummary {
    return {
      id: pack.id,
      name: pack.name,
      code: pack.code,
      itemCount: pack._count.items,
      importCount: pack.importCount,
      createdAt: pack.createdAt.toISOString(),
    };
  }
}
