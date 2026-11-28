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

export const MAX_CLASS_GROUP_DEADLINES = 300;
// Prazos que ja passaram continuam visiveis uns dias (para quem ainda nao
// os marcou como feitos), depois saem da lista.
const PAST_GRACE_DAYS = 3;

/**
 * Prazos partilhados da classGroup: registados uma vez, cada membro junta-os as
 * suas tasks. A task fica do membro (pode mudar dificuldade, notas, etc.),
 * mas titulo, data e peso seguem o prazo da classGroup quando este muda.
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
        tasks: { where: { userId }, select: { taskId: true } },
        _count: { select: { tasks: true } },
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

  async create(userId: string, classGroupId: string, dto: CreateClassGroupDeadlineDto) {
    const { classGroup } = await this.access.requireMember(userId, classGroupId);
    const count = await this.prisma.classGroupDeadline.count({ where: { classGroupId } });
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
    // notifyUser nunca lanca: um aviso falhado nao parte o registo.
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
    const { classGroup } = await this.requireEditor(userId, classGroupId, deadlineId);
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
        tasks: { select: { taskId: true, userId: true } },
      },
    });
    // Leva as mudancas para as tasks de quem ja juntou o prazo, pelas regras
    // do TasksService (peso por cadeira, historico, adiamentos).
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
    // As tasks ja juntadas ficam: sao de cada membro.
    await this.prisma.classGroupDeadline.delete({ where: { id: deadlineId } });
  }

  /** Cria a task do membro a partir do prazo, na cadeira que ele escolher. */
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
        tasks: { where: { userId }, select: { taskId: true } },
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
      // Peso que nao cabe na cadeira deste membro (ja tem 100%): junta na
      // mesma, sem peso, em vez de falhar.
      if (
        !(error instanceof BadRequestException) ||
        !deadline.weightPercentage
      ) {
        throw error;
      }
      task = await this.tasks.create(userId, base);
    }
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
    if (row.createdById !== userId && membership.role !== ClassGroupRole.REPRESENTATIVE) {
      throw new ForbiddenException('Only who added it or the class rep.');
    }
    return membership;
  }
}
