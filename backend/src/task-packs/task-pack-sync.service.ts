import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, TaskPackUpdateStatus } from '@prisma/client';
import type { DateCertainty, Effort } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { TasksService } from '../tasks/tasks.service';
import { PushService } from '../push/push.service';
import type { UpdateTaskDto } from '../tasks/dto/update-task.dto';
import { PACK_UPDATES_PAGE_SIZE } from './task-packs.constants';
import { NOT_DELETED } from '../prisma/soft-delete';

/**
 * Fields of an item that are the same for the whole class group and can therefore be
 * updated by the owner. Values already in JSON form (ISO dates) because
 * they go like that into TaskPackUpdate.changes and to the frontend.
 */
export interface PackSharedFields {
  title: string;
  date: string;
  weightPercentage: number | null;
  effort: Effort | null;
  dateCertainty: DateCertainty;
  availableFrom: string | null;
  isBlocked: boolean;
  /** Submission before the presentation (two-phase assignment); null = one phase. */
  submissionDate: string | null;
}

export type PackChanges = Partial<PackSharedFields>;

export interface PackSyncResult {
  updatedItems: number;
  proposalsCreated: number;
}

export interface ChangedPackItem {
  item: { id: string; version: number };
  next: PackSharedFields;
  itemChanges: PackChanges;
}

export interface PackUpdateView {
  id: string;
  taskId: string;
  taskTitle: string;
  packName: string;
  ownerName: string;
  changes: PackChanges;
  current: PackSharedFields;
  createdAt: string;
}

const SHARED_KEYS: readonly (keyof PackSharedFields)[] = [
  'title',
  'date',
  'weightPercentage',
  'effort',
  'dateCertainty',
  'availableFrom',
  'isBlocked',
  'submissionDate',
];

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

interface SharedRow {
  title: string;
  weightPercentage: number | null;
  effort: Effort | null;
  dateCertainty: DateCertainty;
  availableFrom: Date | null;
  isBlocked: boolean;
  submissionDate: Date | null;
}

const fromTask = (t: SharedRow & { date: Date }): PackSharedFields => ({
  title: t.title,
  date: t.date.toISOString(),
  weightPercentage: t.weightPercentage,
  effort: t.effort,
  dateCertainty: t.dateCertainty,
  availableFrom: iso(t.availableFrom),
  isBlocked: t.isBlocked,
  submissionDate: iso(t.submissionDate),
});

export const fromItem = (i: SharedRow & { dueDate: Date }): PackSharedFields =>
  fromTask({ ...i, date: i.dueDate });

/** Fields of `next` that differ from `prev` (with the value of `next`). */
export function diffShared(
  prev: PackSharedFields,
  next: PackSharedFields,
): PackChanges {
  const changes: Record<string, unknown> = {};
  for (const key of SHARED_KEYS) {
    if (prev[key] !== next[key]) changes[key] = next[key];
  }
  return changes;
}

// Reads the stored JSON back, with known keys only (the JSON is written
// by the server, but the column is Json and untyped in the DB).
function readChanges(raw: Prisma.JsonValue): PackChanges {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, unknown> = {};
  for (const key of SHARED_KEYS) {
    if (key in raw) out[key] = (raw as Record<string, unknown>)[key];
  }
  return out;
}

const SHARED_TASK_SELECT = {
  title: true,
  date: true,
  weightPercentage: true,
  effort: true,
  dateCertainty: true,
  availableFrom: true,
  isBlocked: true,
  submissionDate: true,
} satisfies Prisma.TaskSelect;

const IMPORTED_TASK_SELECT = {
  id: true,
  userId: true,
  packItemId: true,
  ...SHARED_TASK_SELECT,
  packUpdates: {
    where: { status: TaskPackUpdateStatus.PENDING },
    select: { id: true, changes: true },
  },
} satisfies Prisma.TaskSelect;

type ImportedTaskRow = Prisma.TaskGetPayload<{
  select: typeof IMPORTED_TASK_SELECT;
}>;

@Injectable()
export class TaskPackSyncService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tasksService: TasksService,
    private readonly push: PushService,
  ) {}

  /**
   * The owner publishes the changes made to THEIR source tasks. Each item
   * that changed goes up a version and each colleague who imported it gets a request
   * (TaskPackUpdate PENDING) with what changed. Nothing changes in the others'
   * accounts without them accepting.
   */
  async publish(ownerId: string, packId: string): Promise<PackSyncResult> {
    await this.linkLegacyItems(ownerId, packId);
    return this.publishItems(ownerId, packId);
  }

  /**
   * Publishes the differences between items and source tasks (all, or only
   * `itemIds`). Does not link old packs: the caller does that first.
   */
  async publishItems(
    ownerId: string,
    packId: string,
    itemIds?: string[],
  ): Promise<PackSyncResult> {
    const pack = await this.prisma.taskPack.findFirst({
      where: { id: packId, ownerId },
      select: {
        id: true,
        name: true,
        owner: { select: { name: true } },
        items: {
          // Only source tasks of the owner (IDOR in depth: the
          // item was created that way, but the filter costs nothing).
          where: {
            sourceTask: { ...NOT_DELETED, userId: ownerId },
            ...(itemIds ? { id: { in: itemIds } } : {}),
          },
          select: {
            id: true,
            version: true,
            title: true,
            dueDate: true,
            weightPercentage: true,
            effort: true,
            dateCertainty: true,
            availableFrom: true,
            isBlocked: true,
            submissionDate: true,
            sourceTask: { select: SHARED_TASK_SELECT },
          },
        },
      },
    });
    if (!pack) throw new NotFoundException('Task pack not found.');

    const changedItems = pack.items.flatMap((item) => {
      if (!item.sourceTask) return [];
      const itemChanges = diffShared(fromItem(item), fromTask(item.sourceTask));
      if (Object.keys(itemChanges).length === 0) return [];
      return [{ item, next: fromTask(item.sourceTask), itemChanges }];
    });
    return this.propagate(pack, changedItems);
  }

  /**
   * Saves the new values on the items (version +1) and creates a request for each
   * colleague who imported them. The caller has already validated pack ownership.
   */
  async propagate(
    pack: { id: string; name: string; owner: { name: string | null } },
    changedItems: ChangedPackItem[],
  ): Promise<PackSyncResult> {
    let updatedItems = 0;
    let proposalsCreated = 0;
    const notifyUserIds = new Set<string>();
    // A single query for the imported tasks of all changed items.
    const importedByItem = await this.loadImportedTasks(
      changedItems.map((c) => c.item.id),
    );

    for (const { item, next, itemChanges } of changedItems) {
      const version = item.version + 1;
      const importedTasks = importedByItem.get(item.id) ?? [];

      const writes: Prisma.PrismaPromise<unknown>[] = [
        this.prisma.taskPackItem.update({
          where: { id: item.id },
          data: {
            version,
            title: next.title,
            dueDate: new Date(next.date),
            weightPercentage: next.weightPercentage,
            effort: next.effort,
            dateCertainty: next.dateCertainty,
            availableFrom: next.availableFrom
              ? new Date(next.availableFrom)
              : null,
            isBlocked: next.isBlocked,
            submissionDate: next.submissionDate
              ? new Date(next.submissionDate)
              : null,
          },
        }),
      ];

      for (const task of importedTasks) {
        // Request still unanswered: merged (the new one wins) so there is
        // always at most one per task.
        const pendingChanges = task.packUpdates.reduce<PackChanges>(
          (acc, u) => ({ ...acc, ...readChanges(u.changes) }),
          {},
        );
        const proposed = { ...pendingChanges, ...itemChanges };
        // Only what is still different on the person's task (it may already have been
        // changed by hand to the same value).
        const current = fromTask(task);
        const changes = diffShared(current, { ...current, ...proposed });
        if (task.packUpdates.length > 0) {
          writes.push(
            this.prisma.taskPackUpdate.deleteMany({
              where: { taskId: task.id, status: TaskPackUpdateStatus.PENDING },
            }),
          );
        }
        if (Object.keys(changes).length === 0) continue;
        writes.push(
          this.prisma.taskPackUpdate.create({
            data: {
              userId: task.userId,
              taskId: task.id,
              packItemId: item.id,
              version,
              changes: changes,
            },
          }),
        );
        proposalsCreated += 1;
        notifyUserIds.add(task.userId);
      }

      await this.prisma.$transaction(writes);
      updatedItems += 1;
    }

    for (const userId of notifyUserIds) {
      void this.push.notifyUserOnce(
        userId,
        'taskPackUpdated',
        {
          name: pack.owner.name ?? '',
          title: pack.name,
          url: '/task-packs',
        },
        `taskPackUpdated:${pack.id}:${userId}`,
      );
    }
    return { updatedItems, proposalsCreated };
  }

  private async loadImportedTasks(packItemIds: string[]) {
    const byItem = new Map<string, ImportedTaskRow[]>();
    if (packItemIds.length === 0) return byItem;
    const tasks = await this.prisma.task.findMany({
      where: { packItemId: { in: packItemIds } },
      select: IMPORTED_TASK_SELECT,
    });
    for (const task of tasks) {
      if (!task.packItemId) continue;
      const list = byItem.get(task.packItemId) ?? [];
      list.push(task);
      byItem.set(task.packItemId, list);
    }
    return byItem;
  }

  /**
   * Packs created before sync existed do not know which owner task each
   * item came from, nor which colleague tasks came from it. Links them once, before
   * the first "Publish updates":
   * - source: OWNER task with the same title (and the same official Area, if the
   *   item has one); several candidates -> the one with the date closest to the item's.
   * - imported: tasks of others with the same title and EXACTLY the item
   *   date (the import copies it to the millisecond), still unlinked, and in the same
   *   official Area when there is one. Each one only gets a request to approve.
   */
  async linkLegacyItems(ownerId: string, packId: string) {
    const items = await this.prisma.taskPackItem.findMany({
      where: {
        packId,
        pack: { ownerId },
        sourceTaskId: null,
        legacyLinkCheckedAt: null,
      },
      select: {
        id: true,
        title: true,
        dueDate: true,
        areaId: true,
        version: true,
      },
    });
    if (items.length === 0) return;
    const titles = [...new Set(items.map((i) => i.title))];
    const dates = [...new Set(items.map((i) => i.dueDate))];
    // One findMany for the sources (owner tasks) and another for the imported
    // tasks still unlinked, instead of two per item.
    const [ownerTasks, orphanTasks] = await Promise.all([
      this.prisma.task.findMany({
        where: { userId: ownerId, title: { in: titles } },
        select: { id: true, title: true, date: true, areaId: true },
      }),
      this.prisma.task.findMany({
        where: {
          userId: { not: ownerId },
          packItemId: null,
          title: { in: titles },
          date: { in: dates },
        },
        select: { id: true, title: true, date: true, areaId: true },
      }),
    ]);
    const sameArea = (itemAreaId: string | null, taskAreaId: string | null) =>
      !itemAreaId || taskAreaId === itemAreaId;
    // Each imported task is only linked to the first item that claims it.
    const claimed = new Set<string>();
    const writes: Prisma.PrismaPromise<unknown>[] = [];
    for (const item of items) {
      const distance = (d: Date) =>
        Math.abs(d.getTime() - item.dueDate.getTime());
      const source = ownerTasks
        .filter(
          (t) => t.title === item.title && sameArea(item.areaId, t.areaId),
        )
        .sort((a, b) => distance(a.date) - distance(b.date))[0];
      if (source) {
        writes.push(
          this.prisma.taskPackItem.update({
            where: { id: item.id },
            data: { sourceTaskId: source.id },
          }),
        );
      }
      const matchedIds = orphanTasks
        .filter(
          (t) =>
            !claimed.has(t.id) &&
            t.title === item.title &&
            t.date.getTime() === item.dueDate.getTime() &&
            sameArea(item.areaId, t.areaId),
        )
        .map((t) => t.id);
      if (matchedIds.length === 0) continue;
      matchedIds.forEach((id) => claimed.add(id));
      writes.push(
        this.prisma.task.updateMany({
          where: {
            id: { in: matchedIds },
            userId: { not: ownerId },
            packItemId: null,
          },
          data: { packItemId: item.id, packItemVersion: item.version },
        }),
      );
    }
    // Searched once: items without a source are not looked up again (B-35).
    writes.push(
      this.prisma.taskPackItem.updateMany({
        where: { id: { in: items.map((i) => i.id) }, pack: { ownerId } },
        data: { legacyLinkCheckedAt: new Date() },
      }),
    );
    await this.prisma.$transaction(writes);
  }

  async listPending(userId: string): Promise<PackUpdateView[]> {
    const updates = await this.prisma.taskPackUpdate.findMany({
      where: {
        userId,
        status: TaskPackUpdateStatus.PENDING,
        task: NOT_DELETED,
      },
      orderBy: { createdAt: 'desc' },
      take: PACK_UPDATES_PAGE_SIZE,
      select: {
        id: true,
        changes: true,
        createdAt: true,
        task: { select: { id: true, ...SHARED_TASK_SELECT } },
        packItem: {
          select: {
            pack: { select: { name: true, owner: { select: { name: true } } } },
          },
        },
      },
    });
    return updates.map((u) => ({
      id: u.id,
      taskId: u.task.id,
      taskTitle: u.task.title,
      packName: u.packItem.pack.name,
      ownerName: u.packItem.pack.owner.name ?? '',
      changes: readChanges(u.changes),
      current: fromTask(u.task),
      createdAt: u.createdAt.toISOString(),
    }));
  }

  /**
   * Applies the request through the usual TasksService.update (ownership, 100%
   * weight limit, postponement count...). If that validation fails, the
   * request stays PENDING and the business rule error returns to the user.
   */
  async accept(userId: string, updateId: string) {
    const update = await this.findPendingOrThrow(userId, updateId);
    const changes = readChanges(update.changes);
    const dto: UpdateTaskDto = { ...changes };
    // A date change coming from the pack owner is not a postponement of yours.
    const task = await this.tasksService.update(userId, update.taskId, dto, {
      countPostpone: false,
    });
    await this.prisma.$transaction([
      this.prisma.taskPackUpdate.update({
        where: { id: update.id },
        data: { status: TaskPackUpdateStatus.ACCEPTED, decidedAt: new Date() },
      }),
      this.prisma.task.update({
        where: { id: update.taskId, userId },
        data: { packItemVersion: update.version },
      }),
    ]);
    return task;
  }

  async reject(userId: string, updateId: string): Promise<void> {
    const update = await this.findPendingOrThrow(userId, updateId);
    await this.prisma.$transaction([
      this.prisma.taskPackUpdate.update({
        where: { id: update.id },
        data: { status: TaskPackUpdateStatus.REJECTED, decidedAt: new Date() },
      }),
      // Reject = "I keep my version": this one is not proposed again.
      this.prisma.task.update({
        where: { id: update.taskId, userId },
        data: { packItemVersion: update.version },
      }),
    ]);
  }

  private async findPendingOrThrow(userId: string, id: string) {
    const update = await this.prisma.taskPackUpdate.findFirst({
      where: {
        id,
        userId,
        status: TaskPackUpdateStatus.PENDING,
        task: NOT_DELETED,
      },
      select: { id: true, taskId: true, version: true, changes: true },
    });
    if (!update) throw new NotFoundException('Update not found.');
    return update;
  }
}
