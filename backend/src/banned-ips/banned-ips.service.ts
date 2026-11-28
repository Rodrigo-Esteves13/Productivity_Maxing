import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateBannedIpDto } from './dto/create-banned-ip.dto';
import { BAN_DURATION_MS, DEFAULT_BAN_DURATION } from './banned-ips.constants';

// null expiry = permanent, so a ban without a date keeps blocking.
function isExpired(expiresAtMs: number | null, nowMs: number): boolean {
  return expiresAtMs !== null && expiresAtMs <= nowMs;
}

function withExpiredFlag<T extends { expiresAt: Date | null }>(
  row: T,
  nowMs: number,
) {
  return {
    ...row,
    isExpired: isExpired(row.expiresAt?.getTime() ?? null, nowMs),
  };
}

/**
 * Blocks banned IPs before everything else (see BannedIpGuard, first
 * APP_GUARD in app.module.ts, runs even before MaintenanceGuard). That
 * means at LEAST one check on every API request, so we keep an in-memory
 * Map (ip -> expiry) instead of hitting the DB on every request. Same cost
 * reasoning that led LoggingThrottlerGuard to aggregate in memory before
 * writing. The Map is the source of truth for the Guard; the DB is the source of truth for
 * surviving a restart (reloaded in onModuleInit) and for the admin page to
 * list/manage.
 *
 * Expiry has no refresh interval: the expiry moment is cached with the IP and
 * compared on each check, so a temporary ban stops blocking on time. Expired
 * rows stay in the DB (shown as expired on the admin page) until removed or
 * until the same IP is banned again.
 *
 * Single instance assumption (S-34): the Map lives in the memory of this
 * process. With 2 or more instances, a ban made on one does not reach the
 * others until they restart. If scaling horizontally: propagate ban/unban via
 * pub/sub (Redis) or read the DB on every request with a short cache (a few
 * seconds), accepting that maximum propagation delay.
 */
@Injectable()
export class BannedIpsService implements OnModuleInit {
  private readonly logger = new Logger(BannedIpsService.name);
  // ip -> expiry in epoch milliseconds (null = permanent).
  private cache = new Map<string, number | null>();

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit() {
    const rows = await this.prisma.bannedIp.findMany({
      where: { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
      select: { ip: true, expiresAt: true },
    });
    this.cache = new Map(
      rows.map((r) => [r.ip, r.expiresAt?.getTime() ?? null]),
    );
    this.logger.log(`Loaded ${this.cache.size} banned IP(s) into the cache.`);
  }

  // Called by BannedIpGuard on ALL requests: it has to be synchronous
  // and O(1), never a DB query.
  isBanned(ip: string): boolean {
    const expiresAtMs = this.cache.get(ip);
    if (expiresAtMs === undefined) return false;
    if (!isExpired(expiresAtMs, Date.now())) return true;
    this.cache.delete(ip);
    return false;
  }

  async findAll() {
    const rows = await this.prisma.bannedIp.findMany({
      orderBy: { createdAt: 'desc' },
      include: { bannedBy: { select: { id: true, name: true, email: true } } },
    });
    const now = Date.now();
    return rows.map((row) => withExpiredFlag(row, now));
  }

  async ban(adminUserId: string, dto: CreateBannedIpDto) {
    const existing = await this.prisma.bannedIp.findUnique({
      where: { ip: dto.ip },
    });
    const now = Date.now();
    if (existing && !withExpiredFlag(existing, now).isExpired) {
      throw new ConflictException(`${dto.ip} is already banned.`);
    }

    const durationMs = BAN_DURATION_MS[dto.duration ?? DEFAULT_BAN_DURATION];
    const expiresAt = durationMs === null ? null : new Date(now + durationMs);
    const data = {
      reason: dto.reason ?? null,
      bannedByUserId: adminUserId,
      expiresAt,
    };
    // `ip` is unique: banning an IP again after its ban expired reuses the row.
    const saved = existing
      ? await this.prisma.bannedIp.update({
          where: { id: existing.id },
          data: { ...data, createdAt: new Date(now) },
        })
      : await this.prisma.bannedIp.create({ data: { ip: dto.ip, ...data } });
    // The effect on blocking is immediate: it does not wait for the next restart
    // or for a periodic refresh.
    this.cache.set(dto.ip, expiresAt?.getTime() ?? null);
    return withExpiredFlag(saved, now);
  }

  async unban(id: string) {
    const existing = await this.prisma.bannedIp.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Banned IP not found.');
    }

    await this.prisma.bannedIp.delete({ where: { id } });
    this.cache.delete(existing.ip);
    return { unbanned: existing.ip };
  }
}
