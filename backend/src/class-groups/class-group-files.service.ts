import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { getNotebookAttachmentsBucket } from '../config/app.config';
import {
  validateAttachmentUpload,
  withDownloadName,
} from '../notebook/attachment-validation.util';
import { ClassGroupAccessService } from './class-group-access.service';
import { MAX_FILES_PER_CLASS_GROUP } from './class-groups.constants';

// Same private bucket as the Notebook attachments, in its own folder.
const FILES_BUCKET = getNotebookAttachmentsBucket();
const STORAGE_PREFIX = 'turmas';
const SIGNED_URL_TTL_SECONDS = 60 * 60;

const FILE_SELECT = {
  id: true,
  storagePath: true,
  originalFileName: true,
  extension: true,
  sizeBytes: true,
  createdAt: true,
  uploadedById: true,
  uploadedBy: { select: { name: true } },
} as const;

export interface ClassGroupFileView {
  id: string;
  originalFileName: string;
  extension: string;
  sizeBytes: number;
  createdAt: string;
  uploadedById: string | null;
  uploadedByName: string | null;
  url: string | null;
}

@Injectable()
export class ClassGroupFilesService {
  private readonly logger = new Logger(ClassGroupFilesService.name);
  private readonly storage: ReturnType<typeof createClient>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ClassGroupAccessService,
  ) {
    this.storage = createClient(
      process.env.SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    );
  }

  async list(
    userId: string,
    classGroupId: string,
  ): Promise<ClassGroupFileView[]> {
    await this.access.requireMember(userId, classGroupId);
    const files = await this.prisma.classGroupFile.findMany({
      where: { classGroupId },
      orderBy: { createdAt: 'desc' },
      select: FILE_SELECT,
    });
    const urls = await this.signPaths(files.map((f) => f.storagePath));
    return files.map(({ storagePath, uploadedBy, createdAt, ...file }) => {
      const url = urls.get(storagePath) ?? null;
      return {
        ...file,
        createdAt: createdAt.toISOString(),
        uploadedByName: uploadedBy?.name ?? null,
        url: url && withDownloadName(url, file.originalFileName),
      };
    });
  }

  async upload(
    userId: string,
    classGroupId: string,
    file: Express.Multer.File,
  ): Promise<{ id: string }> {
    await this.access.requireMember(userId, classGroupId);
    const count = await this.prisma.classGroupFile.count({
      where: { classGroupId },
    });
    if (count >= MAX_FILES_PER_CLASS_GROUP) {
      throw new BadRequestException(
        `A class can have at most ${MAX_FILES_PER_CLASS_GROUP} files.`,
      );
    }

    const { originalFileName, ext, content, contentType } =
      await validateAttachmentUpload(file);
    // Path always generated on the server, never from the uploaded name.
    const path = `${STORAGE_PREFIX}/${classGroupId}/${randomUUID()}.${ext}`;
    const { error } = await this.storage.storage
      .from(FILES_BUCKET)
      .upload(path, content, { contentType, upsert: false });
    if (error) {
      this.logger.error(`Error uploading class file: ${error.message}`);
      throw new BadRequestException(
        'Could not upload the file. Please try again.',
      );
    }

    const created = await this.prisma.classGroupFile.create({
      data: {
        classGroupId,
        uploadedById: userId,
        storagePath: path,
        originalFileName,
        extension: ext,
        sizeBytes: content.length,
      },
      select: { id: true },
    });
    return created;
  }

  async remove(userId: string, classGroupId: string, fileId: string) {
    const membership = await this.access.requireMember(userId, classGroupId);
    const file = await this.prisma.classGroupFile.findFirst({
      where: { id: fileId, classGroupId },
      select: { id: true, storagePath: true, uploadedById: true },
    });
    if (!file) throw new NotFoundException('File not found.');
    this.access.assertRepresentativeOrAuthor(
      membership,
      userId,
      file.uploadedById,
    );

    await this.removeFromStorage([file.storagePath]);
    await this.prisma.classGroupFile.delete({ where: { id: file.id } });
    return { deleted: true };
  }

  // Before deleting the class group (the cascade only deletes rows, not storage).
  async removeAllFor(classGroupId: string): Promise<void> {
    const files = await this.prisma.classGroupFile.findMany({
      where: { classGroupId },
      select: { storagePath: true },
    });
    if (files.length > 0) {
      await this.removeFromStorage(files.map((f) => f.storagePath));
    }
  }

  private async removeFromStorage(paths: string[]): Promise<void> {
    const { error } = await this.storage.storage
      .from(FILES_BUCKET)
      .remove(paths);
    if (error) {
      this.logger.error(`Error deleting class files: ${error.message}`);
      throw new BadRequestException(
        'Could not delete the file. Please try again.',
      );
    }
  }

  private async signPaths(paths: string[]): Promise<Map<string, string>> {
    const urls = new Map<string, string>();
    if (paths.length === 0) return urls;
    const { data, error } = await this.storage.storage
      .from(FILES_BUCKET)
      .createSignedUrls(paths, SIGNED_URL_TTL_SECONDS);
    if (error) {
      this.logger.warn(`Could not sign class file URLs: ${error.message}`);
      return urls;
    }
    for (const item of data ?? []) {
      if (item.signedUrl && item.path) urls.set(item.path, item.signedUrl);
    }
    return urls;
  }
}
