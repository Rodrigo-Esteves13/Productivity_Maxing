import { suggestPriorityKey } from './priority-suggestion.util';
import { effectiveProgressStatus } from '../common/task-readiness.util';
import { roundTo } from '../common/round.util';
import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  InternalServerErrorException,
} from '@nestjs/common';
import {
  DateCertainty,
  Difficulty,
  Effort,
  ProgressStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  accessibleAreaWhere,
  assertAreaAccessible,
} from '../areas/area-access';
import { PeriodsService } from '../academic-programs/periods.service';
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';
import { ImportTasksDto } from './dto/import-tasks.dto';
import { ConfirmOverdueDto } from './dto/confirm-overdue.dto';
import { computeCheckedAt, computeOverdueWindow } from './overdue-window.util';
import { DIFFICULTY_WEIGHT } from '../common/difficulty-weight.util';
import { runWithConcurrencyLimit } from '../common/concurrency.util';
import { TaskMetaCacheService } from '../common/task-meta-cache.service';
import { nextOccurrence } from './recurrence.util';
import { bulkRescheduleTasks } from './bulk-reschedule.util';
import { restoreCutoff } from '../soft-delete/soft-delete.constants';
import {
  getLisbonNow,
  lisbonDayBounds,
  toDateKey,
} from '../common/date-key.util';
import {
  MAX_COURSE_WEIGHT_PERCENT,
  WEIGHT_EPSILON,
  assertWeightFits,
  loadUsedWeightByArea,
} from '../grade-components/weight-budget';
import { nextTaskSortOrder, runWithUserTaskLock } from './user-lock.util';
import type { CursorPaginationDto } from '../common/dto/cursor-pagination.dto';
import { listOrPage, type ListMeta } from '../common/pagination.util';
import { TaskAttachmentsService } from './task-attachments.service';
import { assertBlockerValid, unblockDependents } from './task-blocker';
import { assertTaskOwned } from './task-access';
import { safePrismaSummary } from '../common/prisma-errors';
import { diffTaskFields, type TaskSnapshot } from './task-change-diff';
import {
  ACTIONABLE_DEADLINE_WHERE,
  hasFirmDate,
} from '../common/task-readiness.util';

// Character limit of a task title (subtasks and reviews created
// by the server cut here so validation never fails on save).
const TASK_TITLE_MAX_LENGTH = 200;
// Estimated weight (in %) per difficulty point when the task has no weight.
const DIFFICULTY_TO_WEIGHT_PERCENT = 10;
// PATCH fields that can never be cleared with null (required columns).
const REQUIRED_TASK_FIELDS = [
  'areaId',
  'title',
  'date',
  'type',
  'difficulty',
  'progressStatus',
  'isPinned',
  'recurrenceInterval',
  'dateCertainty',
  'isBlocked',
] as const;

const TASK_INCLUDE = {
  area: true,
  taskType: true,
  academicType: true,
  priority: true,
  // Task checklist, always sorted. The frontend shows "2/5" on
  // cards/rows without requesting anything extra.
  subtasks: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] },
  // Only the number of attachments (paperclip indicator on cards), never the rows.
  _count: { select: { attachments: true } },
} satisfies Prisma.TaskInclude;

// Automatically infer the type of a Task when it includes the relations above
type TaskWithIncludes = Prisma.TaskGetPayload<{
  include: typeof TASK_INCLUDE;
}>;

// How many rows' worth of task.create() calls run in flight at once during
// importTasks(). High enough to actually speed things up over sequential,
// low enough to stay well under typical pooled-connection limits (Supabase/
// PgBouncer session mode here, see PrismaService) even if several users
// import at the same time.
const IMPORT_CREATE_CONCURRENCY = 10;

// How many changes the history of a task returns.
const TASK_CHANGES_PAGE_SIZE = 100;

// Spaced reviews: how many days after completing, and estimated duration.
const SPACED_REVIEW_OFFSETS_DAYS = [1, 3, 7];
const SPACED_REVIEW_MINUTES = 20;

/**
 * The date changed without touching the submission (postpone to tomorrow, pack
 * update...): if the submission would end up after the new date, it moves to that day.
 */
function clampedSubmission(
  current: Date | null,
  newDate: string | undefined,
): { submissionDate?: Date } {
  if (!current || !newDate) return {};
  const presentation = new Date(newDate);
  const dayOf = (d: Date) => d.toISOString().slice(0, 10);
  return dayOf(current) > dayOf(presentation)
    ? { submissionDate: presentation }
    : {};
}

/**
 * Submission of a two-phase assignment: never after the presentation
 * (`date`). Compared by day, so "submit and present on the same day"
 * is valid even with different times.
 */
function checkedSubmissionDate(submission: string, presentation: string): Date {
  const value = new Date(submission);
  if (
    value.toISOString().slice(0, 10) >
    new Date(presentation).toISOString().slice(0, 10)
  ) {
    throw new BadRequestException(
      'The hand-in date must be on or before the presentation date.',
    );
  }
  return value;
}

/** Internal options of create() (do not come from the client). */
export interface CreateTaskExtra {
  /** Links the task to the pack item right in the insert (no extra update). */
  packItem?: { id: string; version: number };
  /** Tasks that will be deleted next: they do not count toward the 100% limit. */
  weightExcludeTaskIds?: string[];
  /**
   * Caller transaction (B-42): the lock, validation and insert run
   * inside it instead of opening a new one (never a nested transaction).
   */
  tx?: Prisma.TransactionClient;
}

@Injectable()
export class TasksService {
  private readonly logger = new Logger(TasksService.name);

  constructor(
    private prisma: PrismaService,
    private periodsService: PeriodsService,
    private taskMetaCache: TaskMetaCacheService,
    private taskAttachments: TaskAttachmentsService,
  ) {}

  /** Explicit periodId (ownership verified) or the active period of the user. */
  async resolvePeriodId(userId: string, periodId?: string): Promise<string> {
    return periodId
      ? (await this.periodsService.findOwnedOrThrow(userId, periodId)).id
      : this.periodsService.resolveActivePeriodId(userId);
  }

  async create(
    userId: string,
    dto: CreateTaskDto,
    extra: CreateTaskExtra = {},
  ) {
    const {
      date,
      type,
      academicType,
      periodId,
      priority,
      recurrenceUntil,
      availableFrom,
      submissionDate,
      ...rest
    } = dto;
    // The Area must be official or private to THIS user: the FK alone accepts
    // any existing UUID, including that of another user's private Area.
    await assertAreaAccessible(this.prisma, userId, dto.areaId);
    // Dependencia: valida o bloqueador e nasce bloqueada enquanto ele estiver aberto.
    const blockerPatch = await this.blockerPatch(userId, undefined, rest);
    const typeIds = await this.resolveTypes(type, academicType);
    const priorityId = await this.resolvePriorityId(priority);

    // If the client (current frontend, still without a period selector) does not
    // send periodId, the user's active period is used. This is what guarantees
    // zero breaking change while the Phase 2 UI does not exist. If it sends
    // an explicit periodId, ownership is validated first (defence against IDOR,
    // same pattern as the rest of the service).
    const resolvedPeriodId = await this.resolvePeriodId(userId, periodId);

    // If the task is born as COMPLETED (e.g. retroactive entry), the streak
    // needs a real completedAt. We cannot rely only on "date"
    // (which is the deadline/target, not the day it was actually completed).
    const completedAt = rest.progressStatus === 'COMPLETED' ? new Date() : null;

    const data = {
      ...rest,
      ...blockerPatch,
      date: new Date(date),
      userId, // Now we are absolutely sure the ID is not empty!
      periodId: resolvedPeriodId,
      completedAt,
      priorityId,
      ...typeIds,
      ...(extra.packItem
        ? {
            packItemId: extra.packItem.id,
            packItemVersion: extra.packItem.version,
          }
        : {}),
      ...(recurrenceUntil
        ? { recurrenceUntil: new Date(recurrenceUntil) }
        : {}),
      ...(availableFrom ? { availableFrom: new Date(availableFrom) } : {}),
      ...(submissionDate
        ? { submissionDate: checkedSubmissionDate(submissionDate, date) }
        : {}),
    };

    // B-42: user lock -> weight -> sortOrder -> insert, all in the same
    // transaction. Two parallel requests do not exceed the course 100% nor
    // get the same sortOrder. With extra.tx it reuses the caller's.
    const task = await runWithUserTaskLock(
      this.prisma,
      userId,
      async (tx) => {
        // A course never exceeds 100% (tasks + grade components).
        await assertWeightFits(
          tx,
          {
            userId,
            areaId: dto.areaId,
            periodId: resolvedPeriodId,
            excludeTaskIds: extra.weightExcludeTaskIds,
          },
          dto.weightPercentage,
        );
        // A new task always goes to the end of the manual order, never to 0 (which
        // would jump to the top of someone's list), see the comment on
        // Task.sortOrder in schema.prisma.
        const sortOrder = await nextTaskSortOrder(tx, userId);
        try {
          return await tx.task.create({
            data: { ...data, sortOrder },
            include: TASK_INCLUDE,
          });
        } catch (error) {
          // Stays only in the backend terminal/log, never in the response body:
          // a Prisma error may contain internal details (column names,
          // constraints) that must not go to the client.
          this.logger.error(`Error creating task: ${safePrismaSummary(error)}`);
          throw new InternalServerErrorException(
            'Failed to create task. Please try again.',
          );
        }
      },
      extra.tx,
    );
    return this.toResponse(task);
  }

  async findAll(
    userId: string,
    periodId?: string,
    page: CursorPaginationDto = {},
    meta?: ListMeta,
    tag?: string,
  ) {
    // 'all' = aggregated view ("See all periods"), no filter at all.
    // Omitted = uses the user's active period (automatic declutter, which is what
    // solves Phase 2 without any breaking change for those still calling
    // this endpoint without knowing periods exist). An explicit UUID
    // always goes through findOwnedOrThrow: defence against IDOR.
    const where: Prisma.TaskWhereInput = {
      userId,
      ...(tag ? { tags: { has: tag.trim().toLowerCase() } } : {}),
    };
    if (periodId === 'all') {
      // no periodId filter
    } else if (periodId) {
      where.periodId = (
        await this.periodsService.findOwnedOrThrow(userId, periodId)
      ).id;
    } else {
      where.periodId = await this.periodsService.resolveActivePeriodId(userId);
    }

    const result = await listOrPage(
      (args) =>
        this.prisma.task.findMany({
          where,
          include: TASK_INCLUDE,
          // sortOrder first: it is the manual order (drag-and-drop in TaskGrid,
          // see reorder() below). `date` as tiebreaker covers tasks that
          // were never dragged (all with sortOrder=0 by default);
          // without it, they would be in the arbitrary order Postgres
          // returned them. `id` closes the tiebreak (required for the cursor).
          orderBy: [{ sortOrder: 'asc' }, { date: 'asc' }, { id: 'asc' }],
          ...args,
        }),
      page,
      {
        meta,
        // The cursor is only valid if the task exists in the same scope (user + period).
        cursorExists: async (id) =>
          !!(await this.prisma.task.findFirst({
            where: { ...where, id },
            select: { id: true },
          })),
      },
    );
    if (Array.isArray(result)) return result.map((t) => this.toResponse(t));
    return {
      items: result.items.map((t) => this.toResponse(t)),
      nextCursor: result.nextCursor,
    };
  }

  /**
   * Applies a new manual order (drag-and-drop in TaskGrid) to a
   * set of the user's own tasks. taskIds is the full sequence
   * as it came from the frontend, the sortOrder of each becomes its index
   * in that list. Tasks outside the list (e.g. archived, hidden from the
   * grid) go after them, in the same relative order.
   */
  async reorder(userId: string, taskIds: string[]): Promise<void> {
    const owned = await this.prisma.task.findMany({
      where: { id: { in: taskIds }, userId },
      select: { id: true },
    });

    // Defence against IDOR: if any ID does not belong to this user (or no
    // longer exists), the whole request is rejected. We never silently apply only the
    // "valid" part, the frontend learns that the operation
    // failed and the user sees the list go back to the previous state.
    if (owned.length !== taskIds.length) {
      throw new BadRequestException(
        'One or more tasks in the list do not belong to you.',
      );
    }

    // Tasks outside the list (active filter, archived) move AFTER the
    // reordered ones, keeping their relative order, which is what the
    // frontend shows. Without this, a hidden one with sortOrder 1 ended up
    // interleaved among the reordered ones after reloading.
    // With the user lock (B-42): a parallel create does not compute its
    // sortOrder in the middle of the renumbering (ties).
    await runWithUserTaskLock(this.prisma, userId, async (tx) => {
      await tx.task.updateMany({
        where: { userId, id: { notIn: taskIds } },
        data: { sortOrder: { increment: taskIds.length } },
      });
      // A single UPDATE with unnest instead of N updates (up to 2000 ids). Ownership
      // stays in the write itself (t."userId").
      await tx.$executeRaw`
        UPDATE "Task" AS t
        SET "sortOrder" = v.ord
        FROM unnest(${taskIds}::text[], ${taskIds.map((_, index) => index)}::int[]) AS v(id, ord)
        WHERE t.id = v.id AND t."userId" = ${userId} AND t."deletedAt" IS NULL
      `;
    });
  }

  /**
   * Tasks due today, not yet completed, sorted by priority.
   * Used by the "TodayPlan" widget on the Focus page.
   *
   * Priority = weightPercentage (weight in the final grade) when it exists,
   * otherwise the perceived difficulty as a proxy. It assumes a heavier/harder
   * task deserves to be tackled first in the day. This is a reasonable product
   * choice, not an absolute truth, and it is easy to swap
   * here if you prefer another criterion later.
   */
  async findToday(userId: string) {
    // "Today" in Lisbon, not in the server time zone (UTC on Render): between
    // 00:00 and 01:00 Lisbon time in summer the server is still on the previous day.
    const { start, end } = lisbonDayBounds(toDateKey(getLisbonNow().today));

    const tasks = await this.prisma.task.findMany({
      where: {
        userId,
        // Presents today or, in a two-phase assignment, submits today.
        OR: [
          { date: { gte: start, lt: end } },
          { submissionDate: { gte: start, lt: end } },
        ],
        progressStatus: { not: 'COMPLETED' },
        // Unscheduled/surprise date or locked task: it is not "for today".
        ...ACTIONABLE_DEADLINE_WHERE,
        // An archived period (old semester already closed) must never
        // generate alerts/day plan, see the Phase 4 business rule.
        period: { isArchived: false },
      },
      include: TASK_INCLUDE,
    });

    const priorityScore = (t: TaskWithIncludes) =>
      t.weightPercentage ??
      DIFFICULTY_WEIGHT[t.difficulty] * DIFFICULTY_TO_WEIGHT_PERCENT;

    const sorted = [...tasks].sort(
      (a, b) => priorityScore(b) - priorityScore(a),
    );

    return sorted.map((t) => this.toResponse(t));
  }

  async findOne(userId: string, id: string) {
    const task = await assertTaskOwned(this.prisma, userId, id, {
      include: TASK_INCLUDE,
    });
    return this.toResponse(task);
  }

  // countPostpone=false: the date was changed by someone else (accepted pack
  // update), it was not the user postponing.
  async update(
    userId: string,
    id: string,
    dto: UpdateTaskDto,
    { countPostpone = true }: { countPostpone?: boolean } = {},
  ) {
    const existing = await assertTaskOwned(this.prisma, userId, id, {
      include: TASK_INCLUDE,
    });

    const {
      date,
      type,
      academicType,
      periodId,
      priority,
      recurrenceUntil,
      availableFrom,
      submissionDate,
      ...rest
    } = dto;

    // null in PATCH = "clear the field" (the edit form sends null
    // for emptied fields). Only makes sense on optional columns: on
    // required ones we return 400 instead of letting Prisma blow up (500).
    const clearedRequired = REQUIRED_TASK_FIELDS.filter(
      (key) => (dto as Record<string, unknown>)[key] === null,
    );
    if (clearedRequired.length > 0) {
      throw new BadRequestException(
        `These fields cannot be empty: ${clearedRequired.join(', ')}.`,
      );
    }

    // Same conditional pattern as periodIdUpdate/typeIds above: only touches
    // priorityId if `priority` comes explicitly in the PATCH. Without this,
    // a PATCH that only changes the title, for example, would (because of the
    // `...rest` spread) try to rewrite priorityId with `undefined`
    // whenever the field was not sent. Prisma treats an absent
    // field in the `data` object as "do not touch", but only because this block
    // explicitly removes it from the object before that matters.
    // `priority: ''` or `null` ("No priority" option of the form) clears
    // the priority; before it fell to undefined and the old value stayed.
    // NOT_STARTED of a locked task is only the displayed status. The edit
    // form sends it back as received and that erased the stored status
    // (on unlock it stayed NOT_STARTED forever): the echo is ignored.
    if (
      rest.progressStatus === ProgressStatus.NOT_STARTED &&
      effectiveProgressStatus(existing) === ProgressStatus.NOT_STARTED
    ) {
      delete rest.progressStatus;
    }

    // Completed has no priority: if the final status is COMPLETED, clear it.
    const finalStatus = rest.progressStatus ?? existing.progressStatus;
    const priorityIdUpdate =
      finalStatus === 'COMPLETED'
        ? { priorityId: null }
        : priority !== undefined
          ? {
              priorityId: priority
                ? await this.resolvePriorityId(priority)
                : null,
            }
          : {};

    // We only touch periodId if it comes explicitly in the PATCH and, as
    // in create(), we always validate ownership before accepting (the user could
    // try to move the task into another user's period just by guessing the
    // UUID).
    const periodIdUpdate =
      periodId !== undefined
        ? {
            periodId: (
              await this.periodsService.findOwnedOrThrow(userId, periodId)
            ).id,
          }
        : {};

    // Dependency: only validated when the PATCH brings it.
    // Only when the blocker CHANGES: resending the same one does not lock again a task the user unlocked.
    const blockerPatch =
      rest.blockedByTaskId !== existing.blockedByTaskId
        ? await this.blockerPatch(userId, id, rest)
        : {};

    // Changing Area: same rule as create() (official or mine).
    if (rest.areaId !== undefined && rest.areaId !== existing.areaId) {
      await assertAreaAccessible(this.prisma, userId, rest.areaId);
    }

    // Weight: only validated when it goes up, or when the task changes course/
    // period. Editing the title of a task in an already full course must not
    // fail because of old weights.
    // null = the user cleared the weight (nothing to validate).
    const effectiveWeight =
      rest.weightPercentage !== undefined
        ? rest.weightPercentage
        : existing.weightPercentage;
    const newPeriodId =
      'periodId' in periodIdUpdate ? periodIdUpdate.periodId : undefined;
    const movedScope =
      (rest.areaId !== undefined && rest.areaId !== existing.areaId) ||
      (newPeriodId !== undefined && newPeriodId !== existing.periodId);
    const weightIncreased =
      rest.weightPercentage !== undefined &&
      rest.weightPercentage !== null &&
      rest.weightPercentage > (existing.weightPercentage ?? 0);
    const checkWeight = weightIncreased || (movedScope && !!effectiveWeight);

    // We only touch taskType/academicType if either of the two comes in the PATCH.
    // If only one comes, we use the current task value for the other,
    // so as not to accidentally delete an already set subcategory. Exceptions:
    // `academicType: null`/'' clears the subcategory, and if the type CHANGES the
    // old subcategory is never reused (it belongs to the old type and
    // resolveTypes rejected the swap with 400).
    let typeIds = {};
    if (type !== undefined || academicType !== undefined) {
      const effectiveType = type ?? existing.taskType.key;
      const typeChanged = effectiveType !== existing.taskType.key;
      const effectiveAcademic =
        academicType !== undefined
          ? (academicType ?? undefined)
          : typeChanged
            ? undefined
            : (existing.academicType?.key ?? undefined);
      typeIds = await this.resolveTypes(effectiveType, effectiveAcademic);
    }

    // Automatic completedAt management: only touched when progressStatus
    // actually changes from/to COMPLETED. This is what keeps the streak faithful:
    // we store the exact completion moment instead of using "date" (deadline)
    // as a proxy.
    let completedAtUpdate: {
      completedAt?: Date | null;
      onTime?: null;
      submissionOnTime?: null;
    } = {};
    let justCompleted = false;
    if (rest.progressStatus !== undefined) {
      const wasCompleted = existing.progressStatus === 'COMPLETED';
      const willBeCompleted = rest.progressStatus === 'COMPLETED';
      if (!wasCompleted && willBeCompleted) {
        completedAtUpdate = { completedAt: new Date() };
        justCompleted = true;
      } else if (wasCompleted && !willBeCompleted) {
        // Reopened: the answer "did you finish on time?" no longer applies and is
        // asked again when completed again.
        completedAtUpdate = {
          completedAt: null,
          onTime: null,
          submissionOnTime: null,
        };
      }
      // If it was already COMPLETED and stays COMPLETED, we do not touch it:
      // we do not want to "reset" the original completion date.
    }

    // "Postponed" = the new date is LATER than the one already there. A
    // task moved to an earlier date (rare, but happens when fixing
    // a typo) does not count: this is a historical count of
    // procrastination, not "the date changed". Compared by getTime() instead
    // of string, so as not to depend on the exact format the DTO date-string
    // may take.
    let postponedCountUpdate: { postponedCount?: { increment: number } } = {};
    // Changing the guess of an unscheduled/surprise date is not postponing.
    if (date && countPostpone && hasFirmDate(existing.dateCertainty)) {
      const newDate = new Date(date);
      if (newDate.getTime() > existing.date.getTime()) {
        postponedCountUpdate = { postponedCount: { increment: 1 } };
      }
    }

    // where: { id, userId } instead of just { id }: the findFirst() above already
    // ensures the task belongs to the user before we get here, but
    // repeating the ownership condition in the final update too is defence in
    // depth at no cost: even if a future refactor removes or
    // bypasses the findFirst() above, this alone still prevents an
    // IDOR (a user editing another user's task just by guessing the UUID).
    const updateData = {
      ...rest,
      ...blockerPatch,
      ...(date ? { date: new Date(date) } : {}),
      ...typeIds,
      ...completedAtUpdate,
      ...periodIdUpdate,
      ...priorityIdUpdate,
      ...postponedCountUpdate,
      // undefined = do not touch; null = removes the end of the series.
      ...(recurrenceUntil !== undefined
        ? {
            recurrenceUntil: recurrenceUntil ? new Date(recurrenceUntil) : null,
          }
        : {}),
      // undefined = do not touch; null = already available.
      ...(availableFrom !== undefined
        ? { availableFrom: availableFrom ? new Date(availableFrom) : null }
        : {}),
      // undefined = do not touch; null = back to a single phase.
      ...(submissionDate !== undefined
        ? {
            submissionDate: submissionDate
              ? checkedSubmissionDate(
                  submissionDate,
                  date ?? existing.date.toISOString(),
                )
              : null,
          }
        : clampedSubmission(existing.submissionDate, date)),
    };
    const writeTask = (db: Prisma.TransactionClient) =>
      db.task.update({
        where: { id, userId },
        data: updateData,
        include: TASK_INCLUDE,
      });

    // B-42: when the weight counts, validate and write with the user lock in the
    // same transaction (two parallel PATCHes do not exceed 100%).
    const task = checkWeight
      ? await runWithUserTaskLock(this.prisma, userId, async (tx) => {
          await assertWeightFits(
            tx,
            {
              userId,
              areaId: rest.areaId ?? existing.areaId,
              periodId: newPeriodId ?? existing.periodId,
              excludeTaskId: id,
            },
            effectiveWeight,
          );
          return writeTask(tx);
        })
      : await writeTask(this.prisma);

    // Just became COMPLETED: history, next occurrence (if it
    // repeats), spaced reviews (if the user enabled them) and unlocking of
    // dependents. The new tasks go in the response so the frontend
    // shows them without reloading.
    let spawnedTasks: ReturnType<TasksService['toResponse']>[] = [];
    if (justCompleted) {
      spawnedTasks = await this.applyCompletionSideEffects(userId, [
        { before: existing, after: task },
      ]);
    } else {
      await this.recordChanges(id, existing, task);
    }
    return {
      ...this.toResponse(task),
      ...(spawnedTasks.length > 0 ? { spawnedTasks } : {}),
    };
  }

  /**
   * Validates the requested blocker (if given) and returns what to add to the data
   * written: locked while the blocker is not completed.
   */
  private async blockerPatch(
    userId: string,
    taskId: string | undefined,
    input: { blockedByTaskId?: string | null },
  ): Promise<{ isBlocked?: boolean }> {
    if (!input.blockedByTaskId) return {};
    const { blockerOpen } = await assertBlockerValid(
      this.prisma,
      userId,
      taskId,
      input.blockedByTaskId,
    );
    return blockerOpen ? { isBlocked: true } : {};
  }

  /**
   * Stores in the history the fields this PATCH changed. Best-effort: a failure
   * here must never fail the edit the user just made.
   */
  private async recordChanges(
    taskId: string,
    before: TaskSnapshot,
    after: TaskSnapshot,
  ): Promise<void> {
    const rows = diffTaskFields(before, after);
    if (rows.length === 0) return;
    try {
      await this.prisma.taskChange.createMany({
        data: rows.map((row) => ({ taskId, ...row })),
      });
    } catch (error) {
      this.logger.warn(
        `History of task ${taskId} not saved: ${(error as Error).message}`,
      );
    }
  }

  /** Changes of a user task, most recent first. */
  async listChanges(userId: string, taskId: string) {
    const task = await this.prisma.task.findFirst({
      where: { id: taskId, userId },
      select: { id: true },
    });
    if (!task) throw new NotFoundException('Task not found.');
    return this.prisma.taskChange.findMany({
      where: { taskId },
      orderBy: { createdAt: 'desc' },
      take: TASK_CHANGES_PAGE_SIZE,
      select: {
        id: true,
        field: true,
        fromValue: true,
        toValue: true,
        createdAt: true,
      },
    });
  }

  /**
   * Promotes a checklist step to its own task: inherits Area, type, period
   * and deadline from the parent task (left without weight, for the user to adjust), and the step is
   * removed from the checklist. All in one transaction.
   */
  async createFromSubtask(userId: string, taskId: string, subtaskId: string) {
    const parent = await this.prisma.task.findFirst({
      where: { id: taskId, userId },
    });
    if (!parent) throw new NotFoundException('Task not found.');
    const subtask = await this.prisma.subtask.findFirst({
      where: { id: subtaskId, taskId },
    });
    if (!subtask) throw new NotFoundException('Subtask not found.');

    // sortOrder computed and used with the user lock (B-42): no ties.
    const created = await runWithUserTaskLock(
      this.prisma,
      userId,
      async (tx) => {
        const sortOrder = await nextTaskSortOrder(tx, userId);
        const task = await tx.task.create({
          data: {
            userId,
            areaId: parent.areaId,
            title: subtask.title.slice(0, TASK_TITLE_MAX_LENGTH),
            date: parent.date,
            // The date comes from the parent task, so the certainty about it does too.
            dateCertainty: parent.dateCertainty,
            sortOrder,
            taskTypeId: parent.taskTypeId,
            academicTypeId: parent.academicTypeId,
            periodId: parent.periodId,
            difficulty: parent.difficulty,
            priorityId: parent.priorityId,
            // If the step was already done, the task is born completed.
            ...(subtask.isDone
              ? {
                  progressStatus: 'COMPLETED' as const,
                  completedAt: new Date(),
                }
              : {}),
          },
          include: TASK_INCLUDE,
        });
        // Ownership in the write itself (B-43), not only in the findFirst above.
        await tx.subtask.delete({
          where: { id: subtask.id, taskId, task: { userId } },
        });
        return task;
      },
    );
    return this.toResponse(created);
  }

  /**
   * Tasks created automatically when a task is completed. Never throws:
   * the completion is already saved and must not fail because of this.
   */
  private async spawnFollowUps(userId: string, task: TaskWithIncludes) {
    const spawned: ReturnType<TasksService['toResponse']>[] = [];
    try {
      const next = await this.spawnNextRecurrence(userId, task);
      if (next) spawned.push(next);
      spawned.push(...(await this.spawnSpacedReviews(userId, task)));
    } catch (error) {
      this.logger.error(
        `Error creating automatic tasks: ${safePrismaSummary(error)}`,
      );
    }
    return spawned;
  }

  private async spawnNextRecurrence(userId: string, task: TaskWithIncludes) {
    if (!task.recurrenceFrequency) return null;

    const startOfToday = new Date();
    startOfToday.setUTCHours(0, 0, 0, 0);
    const nextDate = nextOccurrence(
      task.date,
      task.recurrenceFrequency,
      task.recurrenceInterval,
      startOfToday,
      task.recurrenceUntil,
    );
    if (!nextDate) return null;

    // Complete -> reopen -> complete again must not duplicate the next one.
    const duplicate = await this.prisma.task.findFirst({
      where: {
        userId,
        title: task.title,
        date: nextDate,
        areaId: task.areaId,
        recurrenceFrequency: { not: null },
      },
      select: { id: true },
    });
    if (duplicate) return null;

    // sortOrder and insert with the user lock (B-42).
    const created = await runWithUserTaskLock(this.prisma, userId, async (tx) =>
      tx.task.create({
        data: {
          userId,
          areaId: task.areaId,
          title: task.title,
          date: nextDate,
          isPinned: task.isPinned,
          sortOrder: await nextTaskSortOrder(tx, userId),
          taskTypeId: task.taskTypeId,
          academicTypeId: task.academicTypeId,
          topics: task.topics,
          periodId: task.periodId,
          weightPercentage: task.weightPercentage,
          difficulty: task.difficulty,
          // Effort repeats; date certainty and locking do not (the next
          // occurrence has a computed date and starts available).
          effort: task.effort,
          priorityId: task.priorityId,
          referenceLink: task.referenceLink,
          estimatedMinutes: task.estimatedMinutes,
          calendarDurationMinutes: task.calendarDurationMinutes,
          recurrenceFrequency: task.recurrenceFrequency,
          recurrenceInterval: task.recurrenceInterval,
          recurrenceUntil: task.recurrenceUntil,
          // Two phases: the submission moves the same as the date (same lead).
          ...(task.submissionDate
            ? {
                submissionDate: new Date(
                  task.submissionDate.getTime() +
                    (nextDate.getTime() - task.date.getTime()),
                ),
              }
            : {}),
          // grades and final grades belong to this occurrence; the checklist comes back
          // entirely undone.
          subtasks: {
            create: task.subtasks.map((s, index) => ({
              title: s.title,
              sortOrder: index,
            })),
          },
        },
        include: TASK_INCLUDE,
      }),
    );
    return this.toResponse(created);
  }

  // Light reviews at +1/+3/+7 days after completing an academic task
  // that is NOT an event (tests/exams are not "reviewed" after being done).
  private async spawnSpacedReviews(userId: string, task: TaskWithIncludes) {
    if (task.spacedReviewOfTaskId) return [];
    if (!task.academicTypeId || task.academicType?.isEvent) return [];

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { spacedReviewsEnabled: true },
    });
    if (!user?.spacedReviewsEnabled) return [];

    const already = await this.prisma.task.count({
      where: { userId, spacedReviewOfTaskId: task.id },
    });
    if (already > 0) return [];

    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);

    // sortOrder and inserts with the user lock (B-42): all three or none.
    const created = await runWithUserTaskLock(
      this.prisma,
      userId,
      async (tx) => {
        const baseOrder = await nextTaskSortOrder(tx, userId);
        const rows: TaskWithIncludes[] = [];
        for (const [index, offset] of SPACED_REVIEW_OFFSETS_DAYS.entries()) {
          const date = new Date(today);
          date.setUTCDate(date.getUTCDate() + offset);
          rows.push(
            await tx.task.create({
              data: {
                userId,
                areaId: task.areaId,
                title: `Review: ${task.title}`.slice(0, TASK_TITLE_MAX_LENGTH),
                date,
                sortOrder: baseOrder + index,
                taskTypeId: task.taskTypeId,
                academicTypeId: task.academicTypeId,
                topics: task.topics,
                periodId: task.periodId,
                difficulty: Difficulty.VERY_EASY,
                estimatedMinutes: SPACED_REVIEW_MINUTES,
                spacedReviewOfTaskId: task.id,
              },
              include: TASK_INCLUDE,
            }),
          );
        }
        return rows;
      },
    );
    return created.map((t) => this.toResponse(t));
  }

  /**
   * Tasks past their deadline, not yet marked as COMPLETED, and not
   * yet "asked about" today (lastOverdueCheckAt is null or from
   * a day before today). It is the list that feeds the "overdue
   * check-in" modal in the frontend, once a day per task, until you answer.
   */
  async findPendingOverdueCheckins(userId: string) {
    const { startOfToday, overdueCutoff } = computeOverdueWindow(new Date());

    const tasks = await this.prisma.task.findMany({
      where: {
        userId,
        date: { lt: overdueCutoff },
        progressStatus: { not: 'COMPLETED' },
        // No real deadline (unscheduled/surprise) or locked: never overdue.
        ...ACTIONABLE_DEADLINE_WHERE,
        // Tests/exams (isEvent) are not submissions: nobody "marks as done"
        // on the same day, so they never trigger the overdue question.
        NOT: { academicType: { isEvent: true } },
        OR: [
          { lastOverdueCheckAt: null },
          { lastOverdueCheckAt: { lt: startOfToday } },
        ],
        // A forgotten task from an already archived semester must never
        // ask "is this done already?" again, see the Phase 4
        // business rule (this is also what the Go agent queries to decide
        // blocks, since it runs through the same endpoint authenticated by
        // API key, see JwtOrApiKeyAuthGuard in the controller).
        period: { isArchived: false },
      },
      include: TASK_INCLUDE,
      orderBy: { date: 'asc' },
    });

    return tasks.map((t) => this.toResponse(t));
  }

  /**
   * Records the answer to the overdue check-in prompt.
   * - isCompleted true: the task really becomes COMPLETED (same
   *   completedAt logic as the normal update(), so the streak stays reliable), and
   *   stores the grade if given (only when completed).
   * - isCompleted false: we only mark that we already asked; progressStatus
   *   stays as is. By default the question returns tomorrow; with snoozeDays
   *   it only returns after those days.
   *
   * Snoozing N days stores lastOverdueCheckAt in the future (now + N-1 days): the
   * findPendingOverdueCheckins query only includes tasks whose mark is
   * before the start of today, so a future mark hides it until then.
   */
  async confirmOverdue(userId: string, id: string, dto: ConfirmOverdueDto) {
    const existing = await assertTaskOwned(this.prisma, userId, id);

    const now = new Date();
    const checkedAt = computeCheckedAt(
      now,
      dto.isCompleted ? 0 : (dto.snoozeDays ?? 0),
    );

    const task = await this.prisma.task.update({
      where: { id, userId },
      data: {
        lastOverdueCheckAt: checkedAt,
        ...(dto.isCompleted
          ? {
              progressStatus: 'COMPLETED',
              completedAt: now,
              ...(dto.realGrade !== undefined
                ? { realGrade: dto.realGrade }
                : {}),
            }
          : {}),
      },
      include: TASK_INCLUDE,
    });

    // Completing via check-in has to do the same as completing via the normal
    // PATCH: next occurrence, spaced reviews and unlocking dependents.
    const justCompleted =
      dto.isCompleted && existing.progressStatus !== 'COMPLETED';
    const spawnedTasks = justCompleted
      ? await this.applyCompletionSideEffects(userId, [
          { before: existing, after: task },
        ])
      : [];
    return {
      ...this.toResponse(task),
      ...(spawnedTasks.length > 0 ? { spawnedTasks } : {}),
    };
  }

  /**
   * Effects of a task becoming COMPLETED, shared by update(),
   * confirmOverdue() and bulkUpdateStatus() (S-01/B-29): history, next
   * occurrences/reviews and unlocking of the tasks waiting for it.
   * Never throws (the completion is already saved). Returns the created tasks.
   */
  private async applyCompletionSideEffects(
    userId: string,
    completed: Array<{ before: TaskSnapshot; after: TaskWithIncludes }>,
  ) {
    const spawned: ReturnType<TasksService['toResponse']>[] = [];
    for (const { before, after } of completed) {
      await this.recordChanges(after.id, before, after);
      spawned.push(...(await this.spawnFollowUps(userId, after)));
    }
    if (completed.length > 0) {
      try {
        await unblockDependents(
          this.prisma,
          userId,
          completed.map(({ after }) => after.id),
        );
      } catch (error) {
        this.logger.warn(
          `Dependents not unlocked: ${(error as Error).message}`,
        );
      }
    }
    return spawned;
  }

  /**
   * Carries a class group deadline change to the linked tasks (of several
   * users), with the same rules as update() (S-02): the weight is only
   * applied if it fits in each owner's course (otherwise the task keeps the old
   * weight), postponing counts in postponedCount and history is recorded. Each write
   * carries the userId of the task owner. Never throws because of one task.
   */
  async applyLinkedDeadlineChange(
    taskIds: string[],
    changes: {
      title: string;
      date: Date;
      weightPercentage?: number | null;
    },
  ): Promise<void> {
    if (taskIds.length === 0) return;
    const existingTasks = await this.prisma.task.findMany({
      where: { id: { in: taskIds } },
      include: TASK_INCLUDE,
    });
    for (const existing of existingTasks) {
      try {
        const postponed =
          hasFirmDate(existing.dateCertainty) &&
          changes.date.getTime() > existing.date.getTime();
        // Validate the weight and write with the task owner lock (B-42).
        const task = await runWithUserTaskLock(
          this.prisma,
          existing.userId,
          async (tx) => {
            let applyWeight = changes.weightPercentage !== undefined;
            if (
              applyWeight &&
              changes.weightPercentage &&
              changes.weightPercentage > (existing.weightPercentage ?? 0)
            ) {
              try {
                await assertWeightFits(
                  tx,
                  {
                    userId: existing.userId,
                    areaId: existing.areaId,
                    periodId: existing.periodId,
                    excludeTaskId: existing.id,
                  },
                  changes.weightPercentage,
                );
              } catch (error) {
                if (!(error instanceof BadRequestException)) throw error;
                applyWeight = false;
              }
            }
            return tx.task.update({
              where: { id: existing.id, userId: existing.userId },
              data: {
                title: changes.title,
                date: changes.date,
                ...(applyWeight
                  ? { weightPercentage: changes.weightPercentage }
                  : {}),
                ...(postponed ? { postponedCount: { increment: 1 } } : {}),
              },
              include: TASK_INCLUDE,
            });
          },
        );
        await this.recordChanges(existing.id, existing, task);
      } catch (error) {
        this.logger.warn(
          `Class deadline not applied to task ${existing.id}: ${(error as Error).message}`,
        );
      }
    }
  }

  async remove(userId: string, id: string) {
    // Existence/ownership without loading the whole TASK_INCLUDE (B-41).
    const owned = await this.prisma.task.findFirst({
      where: { id, userId },
      select: { id: true },
    });
    if (!owned) {
      throw new NotFoundException(`Task not found or you don't have access.`);
    }
    // Soft delete: attachments, history, study sessions and the Calendar link
    // stay, so "Undo" brings everything back (SoftDeletePurgeService removes
    // them later). updateMany: ownership stays in the write and a race gives 404.
    const { count } = await this.prisma.task.updateMany({
      where: { id, userId },
      data: { deletedAt: new Date() },
    });
    if (count === 0) {
      throw new NotFoundException(`Task not found or you don't have access.`);
    }
    return owned;
  }

  /**
   * Bulk equivalent of update() for progressStatus only (see
   * BulkUpdateStatusDto for why it's scoped this narrowly). updateMany()
   * naturally enforces ownership via the userId in `where` - any id in
   * `ids` that isn't this user's task is just silently excluded from the
   * match, same "not found or no access" outcome as the single-task
   * path, just without a thrown error per missing id (a partial bulk
   * selection shouldn't fail the whole batch).
   *
   * completedAt is handled in two passes so the streak logic from the
   * single-task update() still holds: a task newly moving to COMPLETED
   * gets a fresh completedAt, but one already COMPLETED that's being
   * moved to another status has completedAt cleared - never do we
   * "reset" the completedAt of a task that was already COMPLETED and
   * stays that way, since it's not part of either matched batch below.
   */
  async bulkUpdateStatus(
    userId: string,
    ids: string[],
    progressStatus: ProgressStatus,
  ) {
    if (progressStatus === 'COMPLETED') {
      const pending = await this.prisma.task.findMany({
        where: {
          id: { in: ids },
          userId,
          progressStatus: { not: 'COMPLETED' },
        },
        include: TASK_INCLUDE,
      });
      if (pending.length === 0) return { count: 0 };
      const completedAt = new Date();
      const result = await this.prisma.task.updateMany({
        where: {
          id: { in: pending.map((task) => task.id) },
          userId,
          progressStatus: { not: 'COMPLETED' },
        },
        data: { progressStatus, completedAt, priorityId: null },
      });
      // Same effects as completing one by one (S-01/B-29).
      await this.applyCompletionSideEffects(
        userId,
        pending.map((before) => ({
          before,
          after: {
            ...before,
            progressStatus,
            completedAt,
            priorityId: null,
            priority: null,
          },
        })),
      );
      return { count: result.count };
    }

    // Two writes: either both persist or neither.
    const [result, untouched] = await this.prisma.$transaction([
      this.prisma.task.updateMany({
        where: { id: { in: ids }, userId, progressStatus: 'COMPLETED' },
        data: {
          progressStatus,
          completedAt: null,
          onTime: null,
          submissionOnTime: null,
        },
      }),
      this.prisma.task.updateMany({
        where: {
          id: { in: ids },
          userId,
          progressStatus: { not: 'COMPLETED' },
        },
        data: { progressStatus },
      }),
    ]);
    return { count: result.count + untouched.count };
  }

  /**
   * Bulk set/clear effort. Ownership via userId in `where`: ids of other
   * users simply do not match (same outcome as bulkUpdateStatus).
   */
  async bulkUpdateEffort(userId: string, ids: string[], effort: Effort | null) {
    const result = await this.prisma.task.updateMany({
      where: { id: { in: ids }, userId },
      data: { effort },
    });
    return { count: result.count };
  }

  /** Bulk reschedule, see bulkRescheduleTasks (same postponedCount rule as update()). */
  bulkReschedule(userId: string, ids: string[], date: Date) {
    return bulkRescheduleTasks(this.prisma, userId, ids, date);
  }

  /** Bulk delete - same ownership scoping as bulkUpdateStatus() above. */
  async bulkRemove(userId: string, ids: string[]) {
    const result = await this.prisma.task.updateMany({
      where: { id: { in: ids }, userId },
      data: { deletedAt: new Date() },
    });
    return { count: result.count };
  }

  /** "Undo" of delete: brings soft-deleted tasks back, with the same id. */
  async bulkRestore(userId: string, ids: string[]) {
    const where = { userId, deletedAt: { gte: restoreCutoff() } };
    const deleted = await this.prisma.task.findMany({
      where: { ...where, id: { in: ids } },
      select: { id: true },
    });
    const restoredIds = deleted.map((task) => task.id);
    await this.prisma.task.updateMany({
      where: { ...where, id: { in: restoredIds } },
      data: { deletedAt: null },
    });
    const restored = await this.prisma.task.findMany({
      where: { id: { in: restoredIds }, userId },
      include: TASK_INCLUDE,
    });
    return {
      restored: restored.map((task) => this.toResponse(task)),
      failed: ids.filter((id) => !restoredIds.includes(id)),
    };
  }

  /**
   * Bulk delete inside the caller's transaction (package import in replace
   * mode, B-27). Returns the attachment paths: the caller deletes them
   * from storage with removeAttachmentFiles only after the commit.
   */
  async bulkRemoveInTx(
    tx: Prisma.TransactionClient,
    userId: string,
    ids: string[],
  ): Promise<{ count: number; storagePaths: string[] }> {
    const files = await tx.taskAttachment.findMany({
      where: { userId, taskId: { in: ids } },
      select: { storagePath: true },
    });
    const result = await tx.task.deleteMany({
      where: { id: { in: ids }, userId },
    });
    return {
      count: result.count,
      storagePaths: files.map((f) => f.storagePath),
    };
  }

  removeAttachmentFiles(storagePaths: string[]): Promise<void> {
    return this.taskAttachments.removeStoragePaths(storagePaths);
  }

  /**
   * Excel/CSV import (see ImportTasksDto): creates one task per row.
   * Each row is validated and inserted independently - a single bad row
   * (unknown Area, invalid type key, malformed date that slipped past the
   * DTO's @IsDateString somehow) fails that row only, not the whole batch.
   * A spreadsheet with 40 good rows and 2 typos should still create the
   * 40, with the 2 reported back so the user can fix and re-import just
   * those.
   *
   * Previously this validated AND created one row fully at a time - up to
   * 3 sequential DB round-trips per row (resolveTypes' 1-2 lookups + an
   * Area lookup) before even getting to the create, all `await`ed one
   * after another. For a 500-row import that's up to ~1500 round-trips
   * that could never overlap. Two changes fix that without changing the
   * partial-success behavior at all:
   *
   * 1. Every *lookup* (active TaskTypes, active AcademicTaskTypes, the
   *    distinct Areas referenced, the distinct owned Periods referenced)
   *    is fetched ONCE up front with `findMany({ where: { id/key: { in:
   *    [...] } } })` into in-memory Maps, then every row resolves against
   *    those Maps synchronously - zero DB calls in the per-row validation.
   * 2. The actual `task.create()` calls (the one part of this that has to
   *    stay a real DB write per row) run with bounded concurrency instead
   *    of one full await before starting the next - see
   *    runWithConcurrencyLimit in common/concurrency.util.ts.
   *
   * The active period is still resolved once outside the loop either way
   * (self-healing side effects of resolveActivePeriodId - creating a
   * default program/period on first use - should only happen once per
   * import, not once per row).
   */
  async importTasks(userId: string, dto: ImportTasksDto) {
    const rows = dto.tasks;

    const activePeriodId =
      await this.periodsService.resolveActivePeriodId(userId);

    // --- Batch-fetch every lookup this import could possibly need, once. ---
    const distinctAreaIds = [...new Set(rows.map((r) => r.areaId))];
    const distinctPeriodIds = [
      ...new Set(
        rows.map((r) => r.periodId).filter((id): id is string => !!id),
      ),
    ];

    const [taskTypes, academicTaskTypes, areas, ownedPeriods] =
      await Promise.all([
        this.prisma.taskType.findMany({ where: { isActive: true } }),
        this.prisma.academicTaskType.findMany({ where: { isActive: true } }),
        // Only Areas accessible to this user: another user's private Area
        // is left out of the Map and the row fails with "not found" (see below).
        this.prisma.area.findMany({
          where: {
            id: { in: distinctAreaIds },
            ...accessibleAreaWhere(userId),
          },
        }),
        // Always called, even with distinctPeriodIds empty (`in: []`
        // returns zero rows, normal Prisma behaviour, not a special
        // case). The conditional branch that was here before
        // (`? findMany(...) : Promise.resolve([])`) made TypeScript
        // lose the type inference of the whole tuple returned by
        // Promise.all (two Promise branches with different types),
        // which degraded `ownedPeriods` (and with it `areas` too)
        // to `any[]`, the real cause of the 2 `npm run lint` errors
        // ("Unsafe member access .id on an any value" /
        // "no-unsafe-assignment"). A query that is always the same, with no
        // branch, fixes this at the source instead of only silencing the warning.
        this.prisma.academicPeriod.findMany({
          where: {
            id: { in: distinctPeriodIds },
            program: { userId },
          },
        }),
      ]);

    const taskTypeByKey = new Map(taskTypes.map((t) => [t.key, t]));
    const academicTypeByKey = new Map(academicTaskTypes.map((a) => [a.key, a]));
    const areaById = new Map(areas.map((a) => [a.id, a]));
    const ownedPeriodById = new Map(ownedPeriods.map((p) => [p.id, p]));

    // Weight budget (100% per course+period): key of each pair.
    const budgetKey = (areaId: string, periodId: string | null) =>
      `${areaId}|${periodId ?? ''}`;
    // Sheet courses grouped by period: one loadUsedWeightByArea
    // (3 groupBy) per period instead of one loadUsedWeight per course (B-36).
    const areasByPeriod = new Map<string | null, Set<string>>();
    for (const row of rows) {
      const periodId = row.periodId ?? activePeriodId ?? null;
      const areaIds = areasByPeriod.get(periodId) ?? new Set<string>();
      areaIds.add(row.areaId);
      areasByPeriod.set(periodId, areaIds);
    }

    type PreparedRow = {
      rowNumber: number;
      data: Prisma.TaskCreateManyInput;
    };
    type FailedRow = { rowNumber: number; error: string };
    type RowOutcome = {
      row: number;
      success: boolean;
      taskId?: string;
      error?: string;
    };

    const failed: FailedRow[] = [];
    // Rows already validated and with sortOrder, kept outside the transaction for the
    // row-by-row path if the batch INSERT fails.
    const plan: { ordered?: PreparedRow[] } = {};

    let createOutcomes: RowOutcome[];
    try {
      // B-42: user lock -> used weight -> validation -> sortOrder -> INSERT
      // in the same transaction. Two imports (or one import and one create) in
      // parallel do not exceed the course's 100% or repeat sortOrder.
      createOutcomes = await runWithUserTaskLock(
        this.prisma,
        userId,
        async (tx) => {
          const remainingWeight = new Map<string, number>();
          await Promise.all(
            [...areasByPeriod.entries()].map(async ([periodId, areaIds]) => {
              const usedByArea = await loadUsedWeightByArea(tx, {
                userId,
                periodId,
                areaIds: [...areaIds],
              });
              for (const areaId of areaIds) {
                remainingWeight.set(
                  budgetKey(areaId, periodId),
                  MAX_COURSE_WEIGHT_PERCENT - (usedByArea.get(areaId) ?? 0),
                );
              }
            }),
          );

          // --- Validate every row against the Maps above - no DB calls here. ---
          const prepared: PreparedRow[] = [];
          rows.forEach((row, i) => {
            const rowNumber = i + 1;
            try {
              const typeIds = this.resolveTypesFromCache(
                taskTypeByKey,
                academicTypeByKey,
                row.type,
                row.academicType,
              );

              const area = areaById.get(row.areaId);
              if (!area) {
                throw new BadRequestException(
                  `Area "${row.areaId}" not found.`,
                );
              }

              let resolvedPeriodId = activePeriodId;
              if (row.periodId) {
                if (!ownedPeriodById.has(row.periodId)) {
                  throw new BadRequestException(
                    `Period "${row.periodId}" not found or no access.`,
                  );
                }
                resolvedPeriodId = row.periodId;
              }

              if (row.weightPercentage) {
                const key = budgetKey(area.id, resolvedPeriodId ?? null);
                const left =
                  remainingWeight.get(key) ?? MAX_COURSE_WEIGHT_PERCENT;
                if (row.weightPercentage > left + WEIGHT_EPSILON) {
                  throw new BadRequestException(
                    `This course only has ${Math.max(0, roundTo(left))}% of the final grade left.`,
                  );
                }
                remainingWeight.set(key, left - row.weightPercentage);
              }

              const progressStatus = row.progressStatus ?? 'ON_TRACK';
              const completedAt =
                progressStatus === 'COMPLETED' ? new Date() : null;

              prepared.push({
                rowNumber,
                data: {
                  title: row.title,
                  date: new Date(row.date),
                  userId,
                  areaId: area.id,
                  periodId: resolvedPeriodId,
                  difficulty: row.difficulty ?? 'MEDIUM',
                  effort: row.effort ?? null,
                  progressStatus,
                  weightPercentage: row.weightPercentage ?? null,
                  targetGrade: row.targetGrade ?? null,
                  realGrade: row.realGrade ?? null,
                  topics: row.topics ?? null,
                  completedAt,
                  ...typeIds,
                },
              });
            } catch (error) {
              const message =
                error instanceof BadRequestException
                  ? error.message
                  : 'Unexpected error validating this row.';
              failed.push({ rowNumber, error: message });
              this.logger.warn(
                `Task import row ${rowNumber} failed: ${message}`,
              );
            }
          });

          // sortOrder (B-26): imported tasks go to the end of the manual order, as
          // in create() (current max + 1 + position in the sheet), instead of all at 0.
          const baseOrder = await nextTaskSortOrder(tx, userId);
          const ordered = prepared.map((item, index) => ({
            ...item,
            data: { ...item.data, sortOrder: baseOrder + index },
          }));
          plan.ordered = ordered;

          // A single INSERT for the whole sheet (B-26). Validation was already done in
          // memory, so only rare failures (FK, DB) reach this point; in that case it
          // falls back to the row-by-row path, which keeps partial success.
          const createdRows =
            ordered.length > 0
              ? await tx.task.createManyAndReturn({
                  data: ordered.map((item) => item.data),
                  select: { id: true },
                })
              : [];
          return ordered.map((item, index) => ({
            row: item.rowNumber,
            success: true,
            taskId: createdRows[index].id,
          }));
        },
      );
    } catch (error) {
      // Failed before there were validated rows (lock, weight read): there is
      // nothing to try row by row.
      const ordered = plan.ordered;
      if (!ordered) throw error;
      // The transaction was rolled back by the error, so the row-by-row path
      // runs outside it (rare case: FK or DB).
      this.logger.warn(
        `Task import bulk insert failed, retrying row by row: ${safePrismaSummary(error)}`,
      );
      createOutcomes = await runWithConcurrencyLimit(
        ordered,
        IMPORT_CREATE_CONCURRENCY,
        async (item): Promise<RowOutcome> => {
          try {
            const task = await this.prisma.task.create({ data: item.data });
            return { row: item.rowNumber, success: true, taskId: task.id };
          } catch (rowError) {
            // Same "never leak internals" rule as create() above - a raw
            // Prisma/DB error could contain column/constraint names.
            this.logger.warn(
              `Task import row ${item.rowNumber} failed at insert: ${safePrismaSummary(rowError)}`,
            );
            return {
              row: item.rowNumber,
              success: false,
              error: 'Unexpected error creating this task.',
            };
          }
        },
      );
    }

    const results: RowOutcome[] = [
      ...failed.map((f) => ({
        row: f.rowNumber,
        success: false,
        error: f.error,
      })),
      ...createOutcomes,
    ].sort((a, b) => a.row - b.row);

    const created = results.filter((r) => r.success).length;
    return { created, failed: results.length - created, results };
  }

  // Same shape for every user (this is a global catalog, not scoped to
  // anyone) and hit on every single Dashboard/Tasks page load - see the
  // waterfall fix in Dashboard.tsx/useTasksPage.ts, which made this fire
  // immediately on mount specifically because it's cheap and doesn't
  // change per-request. Caching it turns that into a DB round-trip only
  // once per TTL window (or immediately after an admin actually changes a
  // TaskType/AcademicTaskType - see TaskMetaCacheService.invalidate(),
  // called from TaskTypesService) instead of on every page load from
  // every user.
  async getMeta() {
    const cached =
      this.taskMetaCache.get<Awaited<ReturnType<typeof this.buildMeta>>>();
    if (cached) return cached;

    const meta = await this.buildMeta();
    this.taskMetaCache.set(meta);
    return meta;
  }

  private async buildMeta() {
    const [taskTypes, academicTaskTypes, priorities] = await Promise.all([
      this.prisma.taskType.findMany({
        where: { isActive: true },
        orderBy: { order: 'asc' },
        select: { key: true, label: true, colorHex: true },
      }),
      this.prisma.academicTaskType.findMany({
        where: { isActive: true },
        orderBy: { order: 'asc' },
        include: { taskType: { select: { key: true } } },
      }),
      // No longer Object.values(Priority): it stopped being an enum, it is a
      // catalog editable by the admin (see model Priority/PrioritiesModule).
      // Same shape as taskTypes above (key/label/colorHex), on purpose:
      // the frontend treats both lists the same way (PriorityBadge uses
      // colorHex like the TaskType badges).
      this.prisma.priority.findMany({
        where: { isActive: true },
        orderBy: { order: 'asc' },
        select: { key: true, label: true, colorHex: true },
      }),
    ]);

    return {
      taskTypes,
      academicTaskTypes: academicTaskTypes.map((a) => ({
        key: a.key,
        label: a.label,
        taskTypeKey: a.taskType.key,
        isEvent: a.isEvent,
      })),
      difficulties: Object.values(Difficulty),
      efforts: Object.values(Effort),
      dateCertainties: Object.values(DateCertainty),
      priorities,
      progressStatuses: Object.values(ProgressStatus),
    };
  }

  // Resolves the Priority key ("LOW", "HIGH", or any new key that the
  // admin may create in /admin/priorities) to the real DB id. Same
  // spirit as resolveTypes() just below, but simpler: no parent/child
  // hierarchy to validate, and the field is optional (see the comment
  // on priorityId in schema.prisma). Omitted or empty string = no
  // priority set, undefined goes straight to Prisma as "do not
  // touch this field".
  private async resolvePriorityId(
    priorityKey: string | null | undefined,
  ): Promise<string | null | undefined> {
    if (!priorityKey) return undefined;

    const priority = await this.prisma.priority.findUnique({
      where: { key: priorityKey },
    });
    if (!priority || !priority.isActive) {
      throw new BadRequestException(
        `Priority "${priorityKey}" invalid or inactive.`,
      );
    }
    return priority.id;
  }

  // Resolves the keys ("ACADEMICO", "TRABALHO_PRATICO", ...) coming from the frontend
  // to the real DB IDs, and validates that they exist, are active, and that the
  // academic subcategory really belongs to the given type.
  private async resolveTypes(typeKey: string, academicTypeKey?: string | null) {
    const taskType = await this.prisma.taskType.findUnique({
      where: { key: typeKey },
    });
    if (!taskType || !taskType.isActive) {
      throw new BadRequestException(
        `Task type "${typeKey}" invalid or inactive.`,
      );
    }

    if (!academicTypeKey) {
      return { taskTypeId: taskType.id, academicTypeId: null };
    }

    const academicType = await this.prisma.academicTaskType.findUnique({
      where: { key: academicTypeKey },
    });
    if (
      !academicType ||
      !academicType.isActive ||
      academicType.taskTypeId !== taskType.id
    ) {
      throw new BadRequestException(
        `Academic subcategory "${academicTypeKey}" invalid for type "${typeKey}".`,
      );
    }

    return { taskTypeId: taskType.id, academicTypeId: academicType.id };
  }

  // Same validation as resolveTypes() above, but synchronous and backed by
  // pre-fetched Maps instead of a DB call per invocation - see
  // importTasks(). Any behavior difference here is a bug: this must stay
  // in lockstep with resolveTypes()'s rules (active-only, subcategory must
  // belong to the given type).
  private resolveTypesFromCache(
    taskTypeByKey: Map<string, { id: string; isActive: boolean }>,
    academicTypeByKey: Map<
      string,
      { id: string; isActive: boolean; taskTypeId: string }
    >,
    typeKey: string,
    academicTypeKey?: string,
  ) {
    const taskType = taskTypeByKey.get(typeKey);
    if (!taskType || !taskType.isActive) {
      throw new BadRequestException(
        `Task type "${typeKey}" invalid or inactive.`,
      );
    }

    if (!academicTypeKey) {
      return { taskTypeId: taskType.id, academicTypeId: null };
    }

    const academicType = academicTypeByKey.get(academicTypeKey);
    if (
      !academicType ||
      !academicType.isActive ||
      academicType.taskTypeId !== taskType.id
    ) {
      throw new BadRequestException(
        `Academic subcategory "${academicTypeKey}" invalid for type "${typeKey}".`,
      );
    }

    return { taskTypeId: taskType.id, academicTypeId: academicType.id };
  }

  // We replaced "any" with the type generated by Prisma
  private toResponse(task: TaskWithIncludes) {
    const {
      taskType,
      taskTypeId,
      academicType,
      academicTypeId,
      priority,
      priorityId,
      _count,
      ...rest
    } = task;

    // The "void" statement marks the variables as read by the interpreter,
    // which prevents the @typescript-eslint/no-unused-vars error without having
    // to remove the IDs from the destructuring.
    void taskTypeId;
    void academicTypeId;
    void priorityId;

    const now = new Date();
    const shownPriority = rest.progressStatus === 'COMPLETED' ? null : priority;
    return {
      ...rest,
      // Blocked/not open yet cannot be started: shows NOT_STARTED
      // without touching the stored state (back to normal once unblocked).
      progressStatus: effectiveProgressStatus(rest, now),
      // Only a suggestion (never applied on its own); see priority-suggestion.util.
      suggestedPriorityKey: suggestPriorityKey(
        rest,
        shownPriority?.key ?? null,
        now,
      ),
      attachmentCount: _count?.attachments ?? 0,
      type: taskType.key,
      academicType: academicType?.key ?? null,
      // Fixed-date types (tests, exams): the moment it is marked as
      // done never counts as late (see wasCompletedOnTime in the frontend).
      academicTypeIsEvent: academicType?.isEvent ?? false,
      // priority.key keeps the same string form the frontend already
      // used with the old enum (values.priority etc.): zero change
      // in the forms. colorHex goes separately so PriorityBadge does not
      // need to repeat the color list locally, the same reasoning
      // that led taskType to already include colorHex.
      // A completed task shows no priority (also for old data).
      priority: shownPriority?.key ?? null,
      priorityLabel: shownPriority?.label ?? null,
      priorityColorHex: shownPriority?.colorHex ?? null,
      // Order set in /admin/priorities (lower = higher priority, same
      // convention as the other catalogs), null for tasks without priority,
      // used by the "Priority" sort mode in Tasks.tsx.
      priorityOrder: shownPriority?.order ?? null,
    };
  }
}
