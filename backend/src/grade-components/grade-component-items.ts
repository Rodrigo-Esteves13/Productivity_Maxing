import type { Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import {
  componentsToGradedItems,
  type ComponentGradedItem,
} from './grade-component.util';

/**
 * Loads the grade components that match `where` and returns them as
 * assessed items (realGrade + weightPercentage + areaId), to join the
 * graded tasks in the averages (period, program, credits). Only needs
 * PrismaService, no module, to avoid circular dependencies with
 * AcademicProgramsModule.
 */
export async function loadComponentGradedItems(
  prisma: PrismaService,
  where: Prisma.GradeComponentWhereInput,
): Promise<ComponentGradedItem[]> {
  const rows = await prisma.gradeComponent.findMany({
    where,
    select: {
      areaId: true,
      periodId: true,
      weightPercentage: true,
      aggregation: true,
      bestOfCount: true,
      entries: { select: { grade: true } },
    },
  });
  return componentsToGradedItems(
    rows.map((row) => ({
      ...row,
      aggregation: row.aggregation,
    })),
  );
}
