import { MS_PER_DAY, MS_PER_HOUR } from '../common/time.constants';
import { Injectable, Logger } from '@nestjs/common';
import { Prisma, SecurityEventType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { QuerySecurityLogsDto } from './dto/query-security-logs.dto';
import type {
  SecurityLogSortDirection,
  SecurityLogSortField,
} from './security-logs.constants';

export interface RecordSecurityEventInput {
  type?: SecurityEventType;
  ip: string;
  method: string;
  path: string;
  userAgent?: string | null;
  userId?: string | null;
  // Number of blocks aggregated in this row (see LoggingThrottlerGuard: instead
  // of 1 write per blocked request, it aggregates in memory and flushes
  // periodically with the real count, so as not to exhaust the connection pool
  // during a burst).
  count?: number;
}

// Stable tiebreaker (date and id): without it, skip/take pages could
// repeat or skip rows with the same value in the sorted column.
function logOrderBy(
  sortBy: SecurityLogSortField = 'createdAt',
  direction: SecurityLogSortDirection = 'desc',
): Prisma.SecurityLogOrderByWithRelationInput[] {
  if (sortBy === 'createdAt') return [{ createdAt: direction }, { id: 'asc' }];
  const primary: Prisma.SecurityLogOrderByWithRelationInput[] =
    sortBy === 'user'
      ? [
          { user: { name: { sort: direction, nulls: 'last' } } },
          { user: { email: direction } },
        ]
      : [{ [sortBy]: direction }];
  return [...primary, { createdAt: 'desc' }, { id: 'asc' }];
}

const WINDOW_TO_MS: Record<
  NonNullable<QuerySecurityLogsDto['window']>,
  number
> = {
  '1h': MS_PER_HOUR,
  '24h': MS_PER_DAY,
  '7d': 7 * MS_PER_DAY,
};

const DEFAULT_LOG_PAGE_SIZE = 25;
// How many IPs appear in the ranking of the last 24h.
const TOP_IPS_LIMIT = 10;

@Injectable()
export class SecurityLogsService {
  private readonly logger = new Logger('SecurityLogs');

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Called by LoggingThrottlerGuard whenever a request is blocked for
   * exceeding the rate limit. Deliberately never throws: a problem
   * writing the audit log must not prevent the 429 from being returned
   * (that would be worse: it would hide the attack itself behind a 500 error).
   */
  async recordEvent(input: RecordSecurityEventInput): Promise<void> {
    try {
      await this.prisma.securityLog.create({
        data: {
          type: input.type ?? SecurityEventType.RATE_LIMIT_EXCEEDED,
          ip: input.ip,
          method: input.method,
          path: input.path,
          userAgent: input.userAgent ?? undefined,
          userId: input.userId ?? undefined,
          count: input.count ?? 1,
        },
      });
    } catch (err) {
      this.logger.error('Failed to persist security log', err as Error);
    }
  }

  async findAll(query: QuerySecurityLogsDto) {
    const where: Prisma.SecurityLogWhereInput = {
      ...(query.ip ? { ip: query.ip } : {}),
      ...(query.path
        ? { path: { contains: query.path, mode: 'insensitive' } }
        : {}),
      ...(query.window
        ? {
            createdAt: {
              gte: new Date(Date.now() - WINDOW_TO_MS[query.window]),
            },
          }
        : {}),
    };

    const [total, logs] = await this.prisma.$transaction([
      this.prisma.securityLog.count({ where }),
      this.prisma.securityLog.findMany({
        where,
        orderBy: logOrderBy(query.sortBy, query.sortDir),
        skip: query.skip ?? 0,
        take: query.take ?? DEFAULT_LOG_PAGE_SIZE,
        include: {
          user: { select: { id: true, email: true, name: true } },
        },
      }),
    ]);

    return {
      total,
      skip: query.skip ?? 0,
      take: query.take ?? DEFAULT_LOG_PAGE_SIZE,
      logs,
    };
  }

  /**
   * Aggregated view for the top of the admin page: recent volume and which
   * IPs are hammering the API the most. groupBy instead of pulling everything into
   * JS, since the table can grow a lot in case of a serious attack.
   */
  async getStats() {
    const now = Date.now();
    const last1h = new Date(now - WINDOW_TO_MS['1h']);
    const last24h = new Date(now - WINDOW_TO_MS['24h']);

    // E-07/E-08: each row aggregates `count` blocked requests (see
    // LoggingThrottlerGuard), so the count is summed instead of counting
    // rows; and only rate limit blocks are included, not the admin's own pad
    // moderation actions (which made the admin IP
    // show up as "top offender").
    const rateLimited = { type: SecurityEventType.RATE_LIMIT_EXCEEDED };
    const [lastHour, last24hSum, topOffenders] = await Promise.all([
      this.prisma.securityLog.aggregate({
        where: { ...rateLimited, createdAt: { gte: last1h } },
        _sum: { count: true },
      }),
      this.prisma.securityLog.aggregate({
        where: { ...rateLimited, createdAt: { gte: last24h } },
        _sum: { count: true },
      }),
      this.prisma.securityLog.groupBy({
        by: ['ip'],
        where: { ...rateLimited, createdAt: { gte: last24h } },
        _sum: { count: true },
        orderBy: { _sum: { count: 'desc' } },
        take: TOP_IPS_LIMIT,
      }),
    ]);

    return {
      totalLastHour: lastHour._sum.count ?? 0,
      totalLast24h: last24hSum._sum.count ?? 0,
      topOffenders: topOffenders.map((row) => ({
        ip: row.ip,
        count: row._sum.count ?? 0,
      })),
    };
  }

  /**
   * Manual cleanup by the admin. No cron/automatic rotation for now: the
   * volume does not justify it yet, and a "Clear old logs" button in the UI is enough.
   */
  async purge(olderThanDays?: number): Promise<{ deleted: number }> {
    const where: Prisma.SecurityLogWhereInput = olderThanDays
      ? {
          createdAt: {
            lt: new Date(Date.now() - olderThanDays * MS_PER_DAY),
          },
        }
      : {};

    const { count } = await this.prisma.securityLog.deleteMany({ where });
    return { deleted: count };
  }
}
