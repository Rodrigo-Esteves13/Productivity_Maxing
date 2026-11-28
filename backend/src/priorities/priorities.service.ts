import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreatePriorityDto } from './dto/create-priority.dto';
import { UpdatePriorityDto } from './dto/update-priority.dto';
import { slugifyToKey } from '../task-types/utils/generate-key';
import { TaskMetaCacheService } from '../common/task-meta-cache.service';

@Injectable()
export class PrioritiesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly taskMetaCache: TaskMetaCacheService,
  ) {}

  findAll(onlyActive: boolean) {
    return this.prisma.priority.findMany({
      where: onlyActive ? { isActive: true } : undefined,
      orderBy: { order: 'asc' },
    });
  }

  async create(dto: CreatePriorityDto) {
    const key = await this.generateUniqueKey(dto.label);
    const created = await this.prisma.priority.create({
      data: { ...dto, key },
    });
    // Only invalidates AFTER the write succeeds, same reasoning as
    // TaskTypesService: if the create fails, the existing cache remains
    // valid, there is no reason to throw it away for a write that never
    // happened.
    this.taskMetaCache.invalidate();
    return created;
  }

  async update(id: string, dto: UpdatePriorityDto) {
    await this.getOrThrow(id);
    const updated = await this.prisma.priority.update({
      where: { id },
      data: dto,
    });
    this.taskMetaCache.invalidate();
    return updated;
  }

  // Soft delete: we never really delete, it would break all Tasks that already
  // point to this Priority (FK), so we only deactivate, same
  // pattern as TaskType.
  async remove(id: string) {
    await this.getOrThrow(id);
    const removed = await this.prisma.priority.update({
      where: { id },
      data: { isActive: false },
    });
    this.taskMetaCache.invalidate();
    return removed;
  }

  private async getOrThrow(id: string) {
    const priority = await this.prisma.priority.findUnique({ where: { id } });
    if (!priority) throw new NotFoundException('Priority not found.');
    return priority;
  }

  private async generateUniqueKey(label: string): Promise<string> {
    const base = slugifyToKey(label);
    let candidate = base;
    let suffix = 2;
    while (
      await this.prisma.priority
        .findUnique({ where: { key: candidate } })
        .then((found) => found !== null)
    ) {
      candidate = `${base}_${suffix}`;
      suffix += 1;
    }
    return candidate;
  }
}
