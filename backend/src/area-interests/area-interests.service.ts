import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { accessibleAreaWhere } from '../areas/area-access';

@Injectable()
export class AreaInterestsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Interest (1 to 5) the user gave to each course. */
  list(userId: string) {
    return this.prisma.areaInterest.findMany({
      where: { userId },
      select: { areaId: true, rating: true },
    });
  }

  async set(userId: string, areaId: string, rating: number) {
    // Official or private to this user (the interest itself always belongs to the user).
    const area = await this.prisma.area.findFirst({
      where: { id: areaId, ...accessibleAreaWhere(userId) },
      select: { id: true },
    });
    if (!area) throw new NotFoundException('Course not found.');

    return this.prisma.areaInterest.upsert({
      where: { userId_areaId: { userId, areaId } },
      create: { userId, areaId, rating },
      update: { rating },
      select: { areaId: true, rating: true },
    });
  }

  /** Removes the interest; deleting one that does not exist is not an error. */
  async remove(userId: string, areaId: string): Promise<void> {
    await this.prisma.areaInterest.deleteMany({ where: { userId, areaId } });
  }
}
