import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ClassGroupRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface ClassGroupMembership {
  role: ClassGroupRole;
  classGroup: { id: string; name: string; membersCanEditNotes: boolean };
}

// Toda a leitura e escrita numa classGroup passa por aqui. Quem nao e membro
// recebe 404, igual a uma classGroup que nao existe (sem enumeracao de ids).
@Injectable()
export class ClassGroupAccessService {
  constructor(private readonly prisma: PrismaService) {}

  async requireMember(
    userId: string,
    classGroupId: string,
  ): Promise<ClassGroupMembership> {
    const membership = await this.prisma.classGroupMember.findUnique({
      where: { classGroupId_userId: { classGroupId, userId } },
      select: {
        role: true,
        classGroup: { select: { id: true, name: true, membersCanEditNotes: true } },
      },
    });
    if (!membership) throw new NotFoundException('Class not found.');
    return membership;
  }

  async requireRepresentative(
    userId: string,
    classGroupId: string,
  ): Promise<ClassGroupMembership> {
    const membership = await this.requireMember(userId, classGroupId);
    if (membership.role !== ClassGroupRole.REPRESENTATIVE) {
      throw new ForbiddenException('Only the class representative can do this.');
    }
    return membership;
  }

  // Representative ou o autor do item (nota, ficheiro, cadeira publicada).
  assertRepresentativeOrAuthor(
    membership: ClassGroupMembership,
    userId: string,
    authorId: string | null,
  ): void {
    if (membership.role === ClassGroupRole.REPRESENTATIVE || authorId === userId) return;
    throw new ForbiddenException(
      'Only the class representative or the author can do this.',
    );
  }

  canEditNotes(membership: ClassGroupMembership): boolean {
    return (
      membership.role === ClassGroupRole.REPRESENTATIVE ||
      membership.classGroup.membersCanEditNotes
    );
  }
}
