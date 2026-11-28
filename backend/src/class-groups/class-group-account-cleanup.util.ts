import type { SupabaseClient } from '@supabase/supabase-js';
import { ClassGroupRole } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { getNotebookAttachmentsBucket } from '../config/app.config';

type CleanupPrisma = Pick<
  PrismaService,
  'classGroupMember' | 'classGroupFile' | 'classGroup'
>;

// Called when deleting an account (AuthService.deleteAccount), BEFORE deleting
// the user. The cascade only removes the ClassGroupMember row; without this:
// - a class group where the person was the only member would be orphaned, with
//   the files in storage forever;
// - a class group whose representative deleted the account would have no
//   representative until someone opened it (ClassGroupsService.ensureRepresentative).
// Standalone function, not a service: AuthModule cannot import ClassGroupsModule
// (which already imports AuthModule).
export async function releaseClassGroupsOfDeletedUser(
  prisma: CleanupPrisma,
  storage: Pick<SupabaseClient, 'storage'>,
  userId: string,
): Promise<void> {
  const memberships = await prisma.classGroupMember.findMany({
    where: { userId },
    select: { classGroupId: true, role: true },
  });

  for (const { classGroupId, role } of memberships) {
    const successor = await prisma.classGroupMember.findFirst({
      where: { classGroupId, userId: { not: userId } },
      orderBy: { joinedAt: 'asc' },
      select: { id: true },
    });

    if (!successor) {
      await deleteClassGroupWithFiles(prisma, storage, classGroupId);
    } else if (role === ClassGroupRole.REPRESENTATIVE) {
      await prisma.classGroupMember.update({
        where: { id: successor.id },
        data: { role: ClassGroupRole.REPRESENTATIVE },
      });
    }
  }
}

async function deleteClassGroupWithFiles(
  prisma: CleanupPrisma,
  storage: Pick<SupabaseClient, 'storage'>,
  classGroupId: string,
): Promise<void> {
  const files = await prisma.classGroupFile.findMany({
    where: { classGroupId },
    select: { storagePath: true },
  });
  if (files.length > 0) {
    const { error } = await storage.storage
      .from(getNotebookAttachmentsBucket())
      .remove(files.map((file) => file.storagePath));
    // Failing here aborts the account deletion before any irreversible
    // step (see the order in AuthService.deleteAccount).
    if (error) throw error;
  }
  await prisma.classGroup.delete({ where: { id: classGroupId } });
}
