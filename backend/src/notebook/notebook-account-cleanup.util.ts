import type { SupabaseClient } from '@supabase/supabase-js';
import type { PrismaService } from '../prisma/prisma.service';
import {
  getNotebookAttachmentsBucket,
  getNotebookBucket,
} from '../config/app.config';

type CleanupPrisma = Pick<
  PrismaService,
  'notebookPhoto' | 'notebookAttachment'
>;

// Paths per remove() request to Storage (small batches, like the
// createSignedUrls of NotebookService).
const REMOVE_BATCH_SIZE = 500;

async function removeInBatches(
  storage: Pick<SupabaseClient, 'storage'>,
  bucket: string,
  paths: string[],
): Promise<void> {
  for (let i = 0; i < paths.length; i += REMOVE_BATCH_SIZE) {
    const { error } = await storage.storage
      .from(bucket)
      .remove(paths.slice(i, i + REMOVE_BATCH_SIZE));
    if (error) throw error;
  }
}

// Called when deleting an account (AuthService.deleteAccount), BEFORE deleting the
// user: the cascade deletes the rows of the notebook entries, photos and
// attachments, but never the files in the buckets. Throws if Storage fails,
// so the account deletion aborts before any irreversible step.
// Standalone function for the same reason as releaseClassGroupsOfDeletedUser (AuthModule
// does not import NotebookModule).
export async function removeNotebookFilesOfDeletedUser(
  prisma: CleanupPrisma,
  storage: Pick<SupabaseClient, 'storage'>,
  userId: string,
): Promise<void> {
  const ownEntry = { notebookEntry: { userId } };
  const [photos, attachments] = await Promise.all([
    prisma.notebookPhoto.findMany({
      where: ownEntry,
      select: { storagePath: true },
    }),
    prisma.notebookAttachment.findMany({
      where: ownEntry,
      select: { storagePath: true },
    }),
  ]);
  await removeInBatches(
    storage,
    getNotebookBucket(),
    photos.map((p) => p.storagePath),
  );
  await removeInBatches(
    storage,
    getNotebookAttachmentsBucket(),
    attachments.map((a) => a.storagePath),
  );
}
