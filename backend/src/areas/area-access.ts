import { NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';

/**
 * An Area is usable by a user if it is OFFICIAL (ownerId = null) or if it is
 * PRIVATE and theirs. This is the ONLY definition of "access to an Area" in the
 * backend: any place that accepts an areaId from the client (tasks, study
 * sessions, notebook, grade components, interests...) must go through here,
 * otherwise a user can attach data to the private catalogue of another just by
 * guessing the UUID (IDOR).
 */
export function accessibleAreaWhere(userId: string): Prisma.AreaWhereInput {
  return { OR: [{ ownerId: null }, { ownerId: userId }] };
}

/**
 * Throws 404 (never 403) if the Area does not exist OR is private to another
 * user: the response is the same in both cases so as not to reveal that the UUID
 * exists.
 */
export async function assertAreaAccessible(
  prisma: Pick<PrismaService, 'area'>,
  userId: string,
  areaId: string,
): Promise<void> {
  const area = await prisma.area.findFirst({
    where: { id: areaId, ...accessibleAreaWhere(userId) },
    select: { id: true },
  });
  if (!area) throw new NotFoundException('Area not found.');
}
