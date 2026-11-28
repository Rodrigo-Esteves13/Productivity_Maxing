import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateTaskTypeDto } from './dto/create-task-type.dto';
import { UpdateTaskTypeDto } from './dto/update-task-type.dto';
import { CreateAcademicTaskTypeDto } from './dto/create-academic-task-type.dto';
import { UpdateAcademicTaskTypeDto } from './dto/update-academic-task-type.dto';
import { slugifyToKey } from './utils/generate-key';
import { TaskMetaCacheService } from '../common/task-meta-cache.service';
import { NOT_DELETED } from '../prisma/soft-delete';

@Injectable()
export class TaskTypesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly taskMetaCache: TaskMetaCacheService,
  ) {}

  // TaskType

  // taskCount (U-A17): tasks of all users with this type, for the impact
  // warning before deactivating. One COUNT per type via the Task(taskTypeId) index;
  // the catalog has few rows.
  async findAllTaskTypes(onlyActive: boolean) {
    const types = await this.prisma.taskType.findMany({
      where: onlyActive ? { isActive: true } : undefined,
      orderBy: { order: 'asc' },
      include: {
        academicTaskTypes: true,
        _count: { select: { tasks: { where: NOT_DELETED } } },
      },
    });
    return types.map(({ _count, ...type }) => ({
      ...type,
      taskCount: _count.tasks,
    }));
  }

  async createTaskType(dto: CreateTaskTypeDto) {
    const key = await this.generateUniqueKey(dto.label, (candidate) =>
      this.prisma.taskType
        .findUnique({ where: { key: candidate } })
        .then((found) => found !== null),
    );
    const created = await this.prisma.taskType.create({
      data: { ...dto, key },
    });
    // Only invalidates AFTER the write succeeds. If the create fails (e.g.
    // validation), the existing cache stays valid, there is no reason to
    // throw it away for a write that never happened.
    this.taskMetaCache.invalidate();
    return created;
  }

  async updateTaskType(id: string, dto: UpdateTaskTypeDto) {
    await this.getTaskTypeOrThrow(id);
    // "key" is never in the dto (nor exists in the DTO), so there is no risk of the
    // update trying to touch it, even by mistake.
    const updated = await this.prisma.taskType.update({
      where: { id },
      data: dto,
    });
    this.taskMetaCache.invalidate();
    return updated;
  }

  // Soft delete: we never really delete. Actually deleting would break all the
  // Tasks that already use this type (FK), so we only deactivate.
  async removeTaskType(id: string) {
    await this.getTaskTypeOrThrow(id);
    const removed = await this.prisma.taskType.update({
      where: { id },
      data: { isActive: false },
    });
    this.taskMetaCache.invalidate();
    return removed;
  }

  private async getTaskTypeOrThrow(id: string) {
    const taskType = await this.prisma.taskType.findUnique({ where: { id } });
    if (!taskType) throw new NotFoundException('TaskType not found.');
    return taskType;
  }

  // AcademicTaskType

  // taskCount: as in findAllTaskTypes, via the Task(academicTypeId) index.
  async findAllAcademicTaskTypes(onlyActive: boolean) {
    const types = await this.prisma.academicTaskType.findMany({
      where: onlyActive ? { isActive: true } : undefined,
      orderBy: { order: 'asc' },
      include: {
        taskType: true,
        _count: { select: { tasks: { where: NOT_DELETED } } },
      },
    });
    return types.map(({ _count, ...type }) => ({
      ...type,
      taskCount: _count.tasks,
    }));
  }

  async createAcademicTaskType(dto: CreateAcademicTaskTypeDto) {
    const parent = await this.prisma.taskType.findUnique({
      where: { id: dto.taskTypeId },
    });
    if (!parent) {
      throw new BadRequestException(
        `Parent TaskType "${dto.taskTypeId}" does not exist.`,
      );
    }

    const key = await this.generateUniqueKey(dto.label, (candidate) =>
      this.prisma.academicTaskType
        .findUnique({ where: { key: candidate } })
        .then((found) => found !== null),
    );

    const { taskTypeId, ...rest } = dto;
    const created = await this.prisma.academicTaskType.create({
      data: { ...rest, key, taskTypeId },
      include: { taskType: true },
    });
    this.taskMetaCache.invalidate();
    return created;
  }

  async updateAcademicTaskType(id: string, dto: UpdateAcademicTaskTypeDto) {
    await this.getAcademicTaskTypeOrThrow(id);

    if (dto.taskTypeId) {
      const parent = await this.prisma.taskType.findUnique({
        where: { id: dto.taskTypeId },
      });
      if (!parent) {
        throw new BadRequestException(
          `Parent TaskType "${dto.taskTypeId}" does not exist.`,
        );
      }
    }

    const updated = await this.prisma.academicTaskType.update({
      where: { id },
      data: dto,
      include: { taskType: true },
    });
    this.taskMetaCache.invalidate();
    return updated;
  }

  async removeAcademicTaskType(id: string) {
    await this.getAcademicTaskTypeOrThrow(id);
    const removed = await this.prisma.academicTaskType.update({
      where: { id },
      data: { isActive: false },
    });
    this.taskMetaCache.invalidate();
    return removed;
  }

  private async getAcademicTaskTypeOrThrow(id: string) {
    const item = await this.prisma.academicTaskType.findUnique({
      where: { id },
    });
    if (!item) throw new NotFoundException('AcademicTaskType not found.');
    return item;
  }

  // Generates the key from the label (see utils/generate-key.ts) and, if it already
  // exists (two types with names that yield the same key, e.g. "Física"
  // and "FISICA"), appends a numeric suffix until a free one is found.
  // The admin never sees this happen: they only type the name.
  private async generateUniqueKey(
    label: string,
    exists: (candidate: string) => Promise<boolean>,
  ): Promise<string> {
    const base = slugifyToKey(label);
    let candidate = base;
    let suffix = 2;
    while (await exists(candidate)) {
      candidate = `${base}_${suffix}`;
      suffix += 1;
    }
    return candidate;
  }
}
