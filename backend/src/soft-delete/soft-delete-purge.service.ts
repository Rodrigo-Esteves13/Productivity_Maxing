import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  getNotebookAttachmentsBucket,
  getNotebookBucket,
} from '../config/app.config';
import { PrismaService } from '../prisma/prisma.service';
import {
  restoreCutoff,
  SOFT_DELETE_PURGE_BATCH,
} from './soft-delete.constants';

export interface PurgeResult {
  tasks: number;
  notebookEntries: number;
}

/** Real removal of soft-deleted rows. Files leave storage before the rows. */
@Injectable()
export class SoftDeletePurgeService {
  private readonly logger = new Logger(SoftDeletePurgeService.name);
  private client?: SupabaseClient;

  constructor(private readonly prisma: PrismaService) {}

  private get storage(): SupabaseClient['storage'] {
    this.client ??= createClient(
      process.env.SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    );
    return this.client.storage;
  }

  /** Cron pass: everything past the retention window. Never throws. */
  async purgeExpired(now: Date = new Date()): Promise<PurgeResult> {
    const deletedAt = { lt: restoreCutoff(now) };
    const result = { tasks: 0, notebookEntries: 0 };
    try {
      result.tasks = await this.purgeTasks({ deletedAt });
      result.notebookEntries = await this.purgeNotebookEntries({ deletedAt });
    } catch (error) {
      // The next pass retries: the rows are still there.
      this.logger.warn(`Purge failed: ${(error as Error).message}`);
    }
    return result;
  }

  /**
   * Removes the soft-deleted tasks matching `scope`, whatever their age. Used
   * before deleting a parent (Area, program) that they still point to.
   */
  async purgeTasks(scope: Prisma.TaskWhereInput): Promise<number> {
    const where: Prisma.TaskWhereInput = {
      deletedAt: { not: null },
      AND: [scope],
    };
    let total = 0;
    for (;;) {
      const rows = await this.prisma.task.findMany({
        where,
        select: { id: true },
        take: SOFT_DELETE_PURGE_BATCH,
      });
      if (rows.length === 0) return total;
      const ids = rows.map((row) => row.id);
      const files = await this.prisma.taskAttachment.findMany({
        where: { taskId: { in: ids } },
        select: { storagePath: true },
      });
      // Task attachments live in the notebook attachments bucket.
      await this.removeFiles(getNotebookAttachmentsBucket(), files);
      const { count } = await this.prisma.task.deleteMany({
        where: { id: { in: ids }, deletedAt: { not: null } },
      });
      total += count;
      if (count === 0 || rows.length < SOFT_DELETE_PURGE_BATCH) return total;
    }
  }

  async purgeNotebookEntries(
    scope: Prisma.NotebookEntryWhereInput,
  ): Promise<number> {
    const where: Prisma.NotebookEntryWhereInput = {
      deletedAt: { not: null },
      AND: [scope],
    };
    let total = 0;
    for (;;) {
      const rows = await this.prisma.notebookEntry.findMany({
        where,
        select: { id: true },
        take: SOFT_DELETE_PURGE_BATCH,
      });
      if (rows.length === 0) return total;
      const ids = rows.map((row) => row.id);
      const inRows = {
        where: { notebookEntryId: { in: ids } },
        select: { storagePath: true },
      };
      const [photos, attachments] = await Promise.all([
        this.prisma.notebookPhoto.findMany(inRows),
        this.prisma.notebookAttachment.findMany(inRows),
      ]);
      await this.removeFiles(getNotebookBucket(), photos);
      await this.removeFiles(getNotebookAttachmentsBucket(), attachments);
      const { count } = await this.prisma.notebookEntry.deleteMany({
        where: { id: { in: ids }, deletedAt: { not: null } },
      });
      total += count;
      if (count === 0 || rows.length < SOFT_DELETE_PURGE_BATCH) return total;
    }
  }

  private async removeFiles(
    bucket: string,
    files: { storagePath: string }[],
  ): Promise<void> {
    if (files.length === 0) return;
    const { error } = await this.storage
      .from(bucket)
      .remove(files.map((file) => file.storagePath));
    if (error) throw error;
  }
}
