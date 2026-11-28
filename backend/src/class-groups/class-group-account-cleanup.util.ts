import type { SupabaseClient } from '@supabase/supabase-js';
import { ClassGroupRole } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { getNotebookAttachmentsBucket } from '../config/app.config';

type CleanupPrisma = Pick<PrismaService, 'classGroupMember' | 'classGroupFile' | 'classGroup'>;

// Chamado ao apagar uma conta (AuthService.deleteAccount), ANTES de apagar o
// utilizador. O cascade so tira a linha de ClassGroupMember; sem isto:
// - uma classGroup em que a pessoa era o unico membro ficava orfa, com os
//   ficheiros para sempre no storage;
// - uma classGroup cujo representative apagou a conta ficava sem representative ate alguem a
//   abrir (ClassGroupsService.ensureRepresentative).
// Funcao solta, nao servico: o AuthModule nao pode importar o ClassGroupsModule
// (que ja importa o AuthModule).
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
    // Falhar aqui aborta o apagar da conta antes de qualquer passo
    // irreversivel (ver a ordem em AuthService.deleteAccount).
    if (error) throw error;
  }
  await prisma.classGroup.delete({ where: { id: classGroupId } });
}
