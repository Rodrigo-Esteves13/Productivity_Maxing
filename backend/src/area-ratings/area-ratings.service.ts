import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { assertAreaAccessible } from '../areas/area-access';
import type { AreaRating } from './area-ratings.types';
import type { SetAreaRatingDto } from './dto/set-area-rating.dto';

const RATING_SELECT = {
  areaId: true,
  teacherRating: true,
  courseLiking: true,
} as const;

type SentFields = Partial<Pick<AreaRating, 'teacherRating' | 'courseLiking'>>;

@Injectable()
export class AreaRatingsService {
  constructor(private readonly prisma: PrismaService) {}

  /** User ratings (only their own, never from others). */
  list(userId: string): Promise<AreaRating[]> {
    return this.prisma.areaRating.findMany({
      where: { userId },
      select: RATING_SELECT,
    });
  }

  /**
   * A missing field keeps the stored value; null clears it. If both end up
   * null, the row is deleted (no rating = no row).
   *
   * No read-and-merge in JS (it lost concurrent requests, one per field): the
   * upsert only writes the sent fields and the cleanup only deletes rows that
   * already have both set to null. Each statement is atomic per row.
   *
   * Lifecycle: AreaRating has onDelete Cascade for User and for Area. If an
   * admin deletes an official Area (only possible without tasks, notebook or
   * components), the ratings of all users for it disappear silently, like
   * AreaTeacherNote. Intentional behaviour.
   */
  async set(
    userId: string,
    areaId: string,
    dto: SetAreaRatingDto,
  ): Promise<AreaRating> {
    // Official or private to this user; same 404 in both cases (no IDOR).
    await assertAreaAccessible(this.prisma, userId, areaId);

    const sent: SentFields = {};
    if (dto.teacherRating !== undefined) sent.teacherRating = dto.teacherRating;
    if (dto.courseLiking !== undefined) sent.courseLiking = dto.courseLiking;

    const saved = await this.prisma.areaRating.upsert({
      where: { userId_areaId: { userId, areaId } },
      create: {
        userId,
        areaId,
        teacherRating: sent.teacherRating ?? null,
        courseLiking: sent.courseLiking ?? null,
      },
      update: sent,
      select: RATING_SELECT,
    });

    if (sent.teacherRating !== undefined) {
      await this.syncSameTeacher(userId, areaId, sent.teacherRating);
    }

    // Deletes only if the row became empty; never touches a row with values.
    await this.prisma.areaRating.deleteMany({
      where: { userId, areaId, teacherRating: null, courseLiking: null },
    });
    return saved;
  }

  /**
   * The same teacher (same name, case-insensitive) in other courses of the
   * user: the teacher rating becomes the same. Only touches the rows of this
   * user.
   */
  private async syncSameTeacher(
    userId: string,
    areaId: string,
    teacherRating: number | null,
  ): Promise<void> {
    const note = await this.prisma.areaTeacherNote.findUnique({
      where: { userId_areaId: { userId, areaId } },
      select: { teacherName: true },
    });
    const name = note?.teacherName.trim();
    if (!name) return;
    const sameTeacher = await this.prisma.areaTeacherNote.findMany({
      where: {
        userId,
        areaId: { not: areaId },
        teacherName: { equals: name, mode: 'insensitive' },
      },
      select: { areaId: true },
    });
    // All or nothing: no partial writes if one of the courses fails.
    await this.prisma.$transaction([
      ...sameTeacher.map((other) =>
        this.prisma.areaRating.upsert({
          where: { userId_areaId: { userId, areaId: other.areaId } },
          create: { userId, areaId: other.areaId, teacherRating },
          update: { teacherRating },
        }),
      ),
      this.prisma.areaRating.deleteMany({
        where: {
          userId,
          areaId: { in: sameTeacher.map((other) => other.areaId) },
          teacherRating: null,
          courseLiking: null,
        },
      }),
    ]);
  }

  /** Deleting a rating that does not exist is not an error. */
  async remove(userId: string, areaId: string): Promise<void> {
    await this.prisma.areaRating.deleteMany({ where: { userId, areaId } });
  }
}
