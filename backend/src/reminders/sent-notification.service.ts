import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { MS_PER_DAY } from '../common/time.constants';
import {
  isForeignKeyViolation,
  isUniqueViolation,
} from '../common/prisma-errors';
import { type SentNotificationKind } from './sent-notification.constants';

/**
 * Durable dedupe of periodic notifications (one row per [user, kind, period]
 * in SentNotification). Replaces the in-memory Maps, which a Render
 * restart (deploy, sleep) wiped, allowing the notification to be resent.
 *
 * Usage: `claim` BEFORE sending (the unique constraint ensures only one
 * run wins, even with two instances), `release` if no channel
 * received it (the next run tries again). `claimedUserIds` is the
 * batch pre-filter (1 query per page) to avoid redoing the work for those who
 * have already been notified.
 */
@Injectable()
export class SentNotificationService {
  constructor(private readonly prisma: PrismaService) {}

  /** true if this request got the marker; false if it already existed. */
  async claim(
    userId: string,
    kind: SentNotificationKind,
    periodKey: string,
  ): Promise<boolean> {
    try {
      await this.prisma.sentNotification.create({
        data: { userId, kind, periodKey },
        select: { id: true },
      });
      return true;
    } catch (err) {
      if (isUniqueViolation(err) || isForeignKeyViolation(err)) {
        return false;
      }
      throw err;
    }
  }

  /** Marks several users at once, without sending (e.g. month with no activity). */
  async markMany(
    userIds: readonly string[],
    kind: SentNotificationKind,
    periodKey: string,
  ): Promise<void> {
    if (userIds.length === 0) return;
    await this.prisma.sentNotification.createMany({
      data: userIds.map((userId) => ({ userId, kind, periodKey })),
      skipDuplicates: true,
    });
  }

  /** Undoes a claim (no device/SMTP received it). */
  async release(
    userId: string,
    kind: SentNotificationKind,
    periodKey: string,
  ): Promise<void> {
    await this.prisma.sentNotification.deleteMany({
      where: { userId, kind, periodKey },
    });
  }

  /** Of the given users, those that already have the marker for this kind and period. */
  async claimedUserIds(
    userIds: readonly string[],
    kind: SentNotificationKind,
    periodKey: string,
  ): Promise<Set<string>> {
    if (userIds.length === 0) return new Set();
    const rows = await this.prisma.sentNotification.findMany({
      where: { userId: { in: [...userIds] }, kind, periodKey },
      select: { userId: true },
    });
    return new Set(rows.map((r) => r.userId));
  }

  /** Deletes markers older than `days` days; returns how many were deleted. */
  async purgeOlderThan(days: number, now = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - days * MS_PER_DAY);
    const { count } = await this.prisma.sentNotification.deleteMany({
      where: { createdAt: { lt: cutoff } },
    });
    return count;
  }
}
