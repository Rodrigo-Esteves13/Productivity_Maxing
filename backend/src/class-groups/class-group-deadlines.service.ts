import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Difficulty, ClassGroupRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from '../push/push.service';
import { TasksService } from '../tasks/tasks.service';
import { ClassGroupAccessService } from './class-group-access.service';
import {
  AdoptClassGroupDeadlineDto,
  CreateClassGroupDeadlineDto,
  UpdateClassGroupDeadlineDto,
} from './dto/class-group.dto';
import { classGroupPath } from './class-groups.constants';
import { MS_PER_DAY } from '../common/time.constants';
import { NOT_DELETED } from '../prisma/soft-delete';

export const MAX_CLASS_GROUP_DEADLINES = 300;
// Deadlines that have already passed stay visible for a few days (for those who
// have not yet marked them as done), then leave the list.
const PAST_GRACE_DAYS = 3;

/**
 * Shared class group deadlines: registered once, each member adds them to their
 * own tasks. The task belongs to the member (they can change difficulty,
 * notes, etc.), but title, date and weight follow the class group deadline
 * when it changes.
 */
@Injectable()
export class ClassGroupDeadlinesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ClassGroupAccessService,
    private readonly tasks: TasksService,
    private readonly push: PushService,
  ) {}

  async list(userId: string, classGroupId: string) {
    await this.access.requireMember(userId, classGroupId);
    const rows = await this.prisma.classGroupDeadline.findMany({
      where: {
        classGroupId,
        dueAt: { gte: new Date(Date.now() - PAST_GRACE_DAYS * MS_PER_DAY) },
      },
      orderBy: { dueAt: 'asc' },
      take: MAX_CLASS_GROUP_DEADLINES,
      select: {
        id: true,
        title: true,
        subject: true,
        dueAt: true,
        weightPercentage: true,
        kind: true,
        createdById: true,
        createdBy: { select: { name: true } },
        tasks: {
          where: { userId, task: NOT_DELETED },
          select: { taskId: true },
        },
        _count: { select: { tasks: { where: { task: NOT_DELETED } } } },
      },
    });
    return rows.map(({ createdBy, tasks, _count, dueAt, ...row }) => ({
      ...row,
      dueAt: dueAt.toISOString(),
      createdByName: createdBy?.name ?? null,
      myTaskId: tasks[0]?.taskId ?? null,
      addedCount: _count.tasks,
    }));
  }

  async create(
    userId: string,
    classGroupId: string,
    dto: CreateClassGroupDeadlineDto,
  ) {
    const { classGroup } = await this.access.requireMember(
      userId,
      classGroupId,
    );
    const count = await this.prisma.classGroupDeadline.count({
      where: { classGroupId },
    });
    if (count >= MAX_CLASS_GROUP_DEADLINES) {
      throw new BadRequestException(
        `A class can have at most ${MAX_CLASS_GROUP_DEADLINES} deadlines.`,
      );
    }
    const deadline = await this.prisma.classGroupDeadline.create({
      data: {
        classGroupId,
        createdById: userId,
        title: dto.title.trim(),
        subject: dto.subject.trim(),
        dueAt: new Date(dto.dueAt),
        weightPercentage: dto.weightPercentage ?? null,
        kind: dto.kind,
      },
      select: { id: true },
    });
    const members = await this.prisma.classGroupMember.findMany({
      where: { classGroupId, userId: { not: userId } },
      select: { userId: true },
    });
    // notifyUser never throws: a failed notification does not break registration.
    for (const member of members) {
      void this.push.notifyUser(member.userId, 'classGroupDeadlineAdded', {
        name: classGroup.name,
        title: `${dto.subject.trim()}: ${dto.title.trim()}`,
        url: classGroupPath(classGroupId),
      });
    }
    return deadline;
  }

  async update(
    userId: string,
    classGroupId: string,
    deadlineId: string,
    dto: UpdateClassGroupDeadlineDto,
  ) {
    const { classGroup } = await this.requireEditor(
      userId,
      classGroupId,
      deadlineId,
    );
    const before = await this.prisma.classGroupDeadline.findUniqueOrThrow({
      where: { id: deadlineId },
      select: { dueAt: true },
    });
    const updated = await this.prisma.classGroupDeadline.update({
      where: { id: deadlineId },
      data: {
        title: dto.title?.trim(),
        subject: dto.subject?.trim(),
        dueAt: dto.dueAt ? new Date(dto.dueAt) : undefined,
        weightPercentage: dto.weightPercentage,
        kind: dto.kind,
      },
      select: {
        title: true,
        subject: true,
        dueAt: true,
        weightPercentage: true,
        tasks: {
          where: { task: NOT_DELETED },
          select: { taskId: true, userId: true },
        },
      },
    });
    // Carries the changes to the tasks of those who already added the deadline,
    // following the TasksService rules (per course weight, history, postponements).
    await this.tasks.applyLinkedDeadlineChange(
      updated.tasks.map((t) => t.taskId),
      {
        title: updated.title,
        date: updated.dueAt,
        ...(dto.weightPercentage !== undefined && {
          weightPercentage: updated.weightPercentage,
        }),
      },
    );
    if (updated.dueAt.getTime() !== before.dueAt.getTime()) {
      for (const link of updated.tasks) {
        if (link.userId === userId) continue;
        void this.push.notifyUser(link.userId, 'classGroupDeadlineMoved', {
          name: classGroup.name,
          title: `${updated.subject}: ${updated.title}`,
          url: classGroupPath(classGroupId),
        });
      }
    }
    return { id: deadlineId };
  }

  async remove(userId: string, classGroupId: string, deadlineId: string) {
    await this.requireEditor(userId, classGroupId, deadlineId);
    // Already added tasks stay: they belong to each member.
    await this.prisma.classGroupDeadline.delete({ where: { id: deadlineId } });
  }

  /** Creates the member task from the deadline, in the course they choose. */
  async adopt(
    userId: string,
    classGroupId: string,
    deadlineId: string,
    dto: AdoptClassGroupDeadlineDto,
  ) {
    await this.access.requireMember(userId, classGroupId);
    const deadline = await this.prisma.classGroupDeadline.findFirst({
      where: { id: deadlineId, classGroupId },
      select: {
        title: true,
        dueAt: true,
        weightPercentage: true,
        kind: true,
        tasks: {
          where: { userId, task: NOT_DELETED },
          select: { taskId: true },
        },
      },
    });
    if (!deadline) throw new NotFoundException('Deadline not found.');
    if (deadline.tasks.length > 0) {
      throw new ConflictException('Already in your tasks.');
    }
    const base = {
      areaId: dto.areaId,
      title: deadline.title,
      date: deadline.dueAt.toISOString(),
      type: 'ACADEMICO',
      academicType: deadline.kind,
      difficulty: Difficulty.MEDIUM,
    };
    let task: { id: string };
    try {
      task = await this.tasks.create(userId, {
        ...base,
        weightPercentage: deadline.weightPercentage,
      });
    } catch (error) {
      // Weight that does not fit in this member's course (already at 100%): adds it
      // anyway, without weight, instead of failing.
      if (
        !(error instanceof BadRequestException) ||
        !deadline.weightPercentage
      ) {
        throw error;
      }
      task = await this.tasks.create(userId, base);
    }
    // A link left by a task the member deleted would clash with the new one.
    await this.prisma.classGroupDeadlineTask.deleteMany({
      where: { deadlineId, userId, task: { deletedAt: { not: null } } },
    });
    await this.prisma.classGroupDeadlineTask.create({
      data: { deadlineId, userId, taskId: task.id },
    });
    return { taskId: task.id };
  }

  private async requireEditor(
    userId: string,
    classGroupId: string,
    deadlineId: string,
  ) {
    const membership = await this.access.requireMember(userId, classGroupId);
    const row = await this.prisma.classGroupDeadline.findFirst({
      where: { id: deadlineId, classGroupId },
      select: { createdById: true },
    });
    if (!row) throw new NotFoundException('Deadline not found.');
    if (
      row.createdById !== userId &&
      membership.role !== ClassGroupRole.REPRESENTATIVE
    ) {
      throw new ForbiddenException('Only who added it or the class rep.');
    }
    return membership;
  }
}
