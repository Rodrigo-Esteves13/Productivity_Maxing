import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { getNotebookAttachmentsBucket } from '../config/app.config';
import {
  renamedFileName,
  validateAttachmentUpload,
  withDownloadName,
} from '../notebook/attachment-validation.util';

// Same private bucket as the Notebook and ClassGroup attachments, in its own folder.
const FILES_BUCKET = getNotebookAttachmentsBucket();
const STORAGE_PREFIX = 'tasks';
const SIGNED_URL_TTL_SECONDS = 60 * 60;
export const MAX_ATTACHMENTS_PER_TASK = 10;

const FILE_SELECT = {
  id: true,
  storagePath: true,
  originalFileName: true,
  extension: true,
  sizeBytes: true,
  createdAt: true,
} as const;

export interface TaskAttachmentView {
  id: string;
  originalFileName: string;
  extension: string;
  sizeBytes: number;
  createdAt: string;
  url: string | null;
}

type StorageClient = Pick<SupabaseClient, 'storage'>;
type AttachmentPrisma = Pick<PrismaService, 'taskAttachment'>;

// Deletes from storage the files of the given tasks (or of all the user's,
// without `taskIds`), BEFORE deleting the rows: the DB cascade does not reach the
// bucket. Standalone function so AuthService.deleteAccount can use it without
// importing TasksModule. Throws if storage fails, so the caller
// decides whether to abort (delete account) or only log (delete task).
export async function removeTaskAttachmentFiles(
  prisma: AttachmentPrisma,
  storage: StorageClient,
  userId: string,
  taskIds?: string[],
): Promise<void> {
  const files = await prisma.taskAttachment.findMany({
    where: { userId, ...(taskIds ? { taskId: { in: taskIds } } : {}) },
    select: { storagePath: true },
  });
  if (files.length === 0) return;
  const { error } = await storage.storage
    .from(FILES_BUCKET)
    .remove(files.map((f) => f.storagePath));
  if (error) throw error;
}

@Injectable()
export class TaskAttachmentsService {
  private readonly logger = new Logger(TaskAttachmentsService.name);
  private readonly storage: ReturnType<typeof createClient>;

  constructor(private readonly prisma: PrismaService) {
    this.storage = createClient(
      process.env.SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    );
  }

  async list(userId: string, taskId: string): Promise<TaskAttachmentView[]> {
    await this.requireOwnedTask(userId, taskId);
    const files = await this.prisma.taskAttachment.findMany({
      where: { taskId, userId },
      orderBy: { createdAt: 'asc' },
      select: FILE_SELECT,
    });
    const urls = await this.signPaths(files.map((f) => f.storagePath));
    return files.map(({ storagePath, createdAt, ...file }) => {
      const url = urls.get(storagePath) ?? null;
      return {
        ...file,
        createdAt: createdAt.toISOString(),
        url: url && withDownloadName(url, file.originalFileName),
      };
    });
  }

  async upload(
    userId: string,
    taskId: string,
    file: Express.Multer.File,
  ): Promise<{ id: string }> {
    await this.requireOwnedTask(userId, taskId);
    const count = await this.prisma.taskAttachment.count({
      where: { taskId, userId },
    });
    if (count >= MAX_ATTACHMENTS_PER_TASK) {
      throw new BadRequestException(
        `A task can have at most ${MAX_ATTACHMENTS_PER_TASK} files.`,
      );
    }

    const { originalFileName, ext, content, contentType } =
      await validateAttachmentUpload(file);
    // Path always generated on the server, never from the uploaded name.
    const path = `${STORAGE_PREFIX}/${userId}/${randomUUID()}.${ext}`;
    const { error } = await this.storage.storage
      .from(FILES_BUCKET)
      .upload(path, content, { contentType, upsert: false });
    if (error) {
      this.logger.error(`Error uploading task attachment: ${error.message}`);
      throw new BadRequestException(
        'Could not upload the file. Please try again.',
      );
    }

    return this.prisma.taskAttachment.create({
      data: {
        taskId,
        userId,
        storagePath: path,
        originalFileName,
        extension: ext,
        sizeBytes: content.length,
      },
      select: { id: true },
    });
  }

  /** Only the visible name; the file in storage does not change. */
  async rename(
    userId: string,
    taskId: string,
    attachmentId: string,
    name: string,
  ) {
    const where = { id: attachmentId, taskId, userId };
    const file = await this.prisma.taskAttachment.findFirst({
      where,
      select: { extension: true },
    });
    if (!file) throw new NotFoundException('File not found.');
    const originalFileName = renamedFileName(name, file.extension);
    if (!originalFileName) {
      throw new BadRequestException('Enter a file name.');
    }
    await this.prisma.taskAttachment.updateMany({
      where,
      data: { originalFileName },
    });
    return { id: attachmentId, originalFileName };
  }

  async remove(userId: string, taskId: string, attachmentId: string) {
    const file = await this.prisma.taskAttachment.findFirst({
      where: { id: attachmentId, taskId, userId },
      select: { id: true, storagePath: true },
    });
    if (!file) throw new NotFoundException('File not found.');

    const { error } = await this.storage.storage
      .from(FILES_BUCKET)
      .remove([file.storagePath]);
    if (error) {
      this.logger.error(`Error deleting task attachment: ${error.message}`);
      throw new BadRequestException(
        'Could not delete the file. Please try again.',
      );
    }
    await this.prisma.taskAttachment.delete({ where: { id: file.id } });
    return { deleted: true };
  }

  // Before deleting tasks (one or in bulk). Best-effort as in Notebook:
  // an orphan file in the bucket is better than a task that cannot be deleted.
  async removeFilesForTasks(userId: string, taskIds: string[]): Promise<void> {
    try {
      await removeTaskAttachmentFiles(
        this.prisma,
        this.storage,
        userId,
        taskIds,
      );
    } catch (err) {
      this.logger.warn(
        `Could not delete task attachments from storage: ${(err as Error).message}`,
      );
    }
  }

  // For callers that delete the rows in a transaction: paths are read beforehand, the
  // file only leaves the bucket after the commit (a rollback does not leave rows
  // pointing to files that no longer exist). A failure is only logged: in the worst
  // case an orphan file stays in the bucket, never a broken attachment.
  async removeStoragePaths(paths: string[]): Promise<void> {
    if (paths.length === 0) return;
    try {
      const { error } = await this.storage.storage
        .from(FILES_BUCKET)
        .remove(paths);
      if (error) throw error;
    } catch (err) {
      this.logger.warn(
        `Could not delete task attachments from storage: ${(err as Error).message}`,
      );
    }
  }

  private async requireOwnedTask(userId: string, taskId: string) {
    const task = await this.prisma.task.findFirst({
      where: { id: taskId, userId },
      select: { id: true },
    });
    if (!task) throw new NotFoundException('Task not found or no access.');
  }

  private async signPaths(paths: string[]): Promise<Map<string, string>> {
    const urls = new Map<string, string>();
    if (paths.length === 0) return urls;
    const { data, error } = await this.storage.storage
      .from(FILES_BUCKET)
      .createSignedUrls(paths, SIGNED_URL_TTL_SECONDS);
    if (error) {
      this.logger.warn(`Could not sign task attachment URLs: ${error.message}`);
      return urls;
    }
    for (const item of data ?? []) {
      if (item.signedUrl && item.path) urls.set(item.path, item.signedUrl);
    }
    return urls;
  }
}
