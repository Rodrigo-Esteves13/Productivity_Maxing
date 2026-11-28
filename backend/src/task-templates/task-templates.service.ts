import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { runWithUserTaskLock } from '../tasks/user-lock.util';
import {
  SaveTaskTemplateDto,
  TaskTemplateDataDto,
} from './dto/task-template.dto';
import { MAX_TASK_TEMPLATES_PER_USER } from './task-templates.constants';

const TEMPLATE_SELECT = {
  id: true,
  name: true,
  data: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.TaskTemplateSelect;

const NAME_TAKEN_MESSAGE = 'Another template already uses that name.';
const NOT_FOUND_MESSAGE = 'Template not found.';

// Plain JSON copy of the validated DTO (class instances and absent fields out).
function toJson(data: TaskTemplateDataDto): Prisma.InputJsonObject {
  return JSON.parse(JSON.stringify(data)) as Prisma.InputJsonObject;
}

// Reusable "new task" form values. Names are unique per user ignoring case,
// which the database constraint alone does not cover: writes take the per-user
// lock so the check and the write are atomic (same for the cap).
@Injectable()
export class TaskTemplatesService {
  constructor(private readonly prisma: PrismaService) {}

  list(userId: string) {
    return this.prisma.taskTemplate.findMany({
      where: { userId },
      orderBy: { name: 'asc' },
      take: MAX_TASK_TEMPLATES_PER_USER,
      select: TEMPLATE_SELECT,
    });
  }

  save(userId: string, dto: SaveTaskTemplateDto) {
    return runWithUserTaskLock(this.prisma, userId, async (tx) => {
      const owned = await this.ownedNames(tx, userId);
      const existing = findByName(owned, dto.name);
      const content = { name: dto.name, data: toJson(dto.data) };
      if (existing) {
        if (!dto.overwrite) throw new ConflictException(NAME_TAKEN_MESSAGE);
        return tx.taskTemplate.update({
          where: { id: existing.id, userId },
          data: content,
          select: TEMPLATE_SELECT,
        });
      }
      if (owned.length >= MAX_TASK_TEMPLATES_PER_USER) {
        throw new BadRequestException(
          `You can keep at most ${MAX_TASK_TEMPLATES_PER_USER} templates.`,
        );
      }
      return tx.taskTemplate.create({
        data: { userId, ...content },
        select: TEMPLATE_SELECT,
      });
    });
  }

  rename(userId: string, id: string, name: string) {
    return runWithUserTaskLock(this.prisma, userId, async (tx) => {
      const owned = await this.ownedNames(tx, userId);
      if (!owned.some((t) => t.id === id)) {
        throw new NotFoundException(NOT_FOUND_MESSAGE);
      }
      const clash = findByName(owned, name);
      if (clash && clash.id !== id) {
        throw new ConflictException(NAME_TAKEN_MESSAGE);
      }
      return tx.taskTemplate.update({
        where: { id, userId },
        data: { name },
        select: TEMPLATE_SELECT,
      });
    });
  }

  async remove(userId: string, id: string) {
    const { count } = await this.prisma.taskTemplate.deleteMany({
      where: { id, userId },
    });
    if (count === 0) throw new NotFoundException(NOT_FOUND_MESSAGE);
  }

  private ownedNames(tx: Prisma.TransactionClient, userId: string) {
    return tx.taskTemplate.findMany({
      where: { userId },
      select: { id: true, name: true },
    });
  }
}

function findByName<T extends { name: string }>(
  templates: T[],
  name: string,
): T | undefined {
  const wanted = name.toLowerCase();
  return templates.find((t) => t.name.toLowerCase() === wanted);
}
