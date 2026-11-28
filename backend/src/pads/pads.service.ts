import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, SecurityEventType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SecurityLogsService } from '../security-logs/security-logs.service';
import { SavePadDto } from './dto/pad.dto';
import {
  QueryAdminPadsDto,
  QueryBlockedSourcesDto,
} from './dto/query-admin-pads.dto';
import {
  ADMIN_BLOCKED_SOURCES_PAGE_SIZE,
  ADMIN_PADS_LIST_PAGE_SIZE,
  ADMIN_PADS_PAGE_SIZE,
  ADMIN_PAD_PREVIEW_LENGTH,
  PAD_ANON_MAX_CONTENT_LENGTH,
  PAD_EXPIRY_MS,
} from './pads.constants';
import { isUniqueViolation } from '../common/prisma-errors';

// Who made the moderation request, for the security log.
export interface AdminRequestInfo {
  adminId: string;
  ip: string;
  method: string;
  path: string;
  userAgent?: string;
}

// Who is reading/writing: an account, or nobody (only the IP hash).
export interface PadViewer {
  userId: string | null;
  ipHash: string | null;
}

// No name of who wrote or locked: the pad is public, showing who
// edited would expose names to strangers. It only says whether it is locked and
// whether the requester is the one who locked it.
export interface PadView {
  slug: string;
  content: string;
  version: number;
  updatedAt: string | null;
  locked: boolean;
  lockedByMe: boolean;
  // Character limit that THIS visitor can save.
  maxLength: number | null;
}

const PAD_SELECT = {
  slug: true,
  content: true,
  version: true,
  updatedAt: true,
  lockedById: true,
} satisfies Prisma.PadSelect;

type PadRow = Prisma.PadGetPayload<{ select: typeof PAD_SELECT }>;

function toView(slug: string, pad: PadRow | null, viewer: PadViewer): PadView {
  const maxLength = viewer.userId ? null : PAD_ANON_MAX_CONTENT_LENGTH;
  if (!pad) {
    return {
      slug,
      content: '',
      version: 0,
      updatedAt: null,
      locked: false,
      lockedByMe: false,
      maxLength,
    };
  }
  const { lockedById, updatedAt, ...rest } = pad;
  return {
    ...rest,
    updatedAt: updatedAt.toISOString(),
    locked: lockedById !== null,
    lockedByMe: lockedById !== null && lockedById === viewer.userId,
    maxLength,
  };
}

@Injectable()
export class PadsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly securityLogs: SecurityLogsService,
  ) {}

  // A pad that does not exist yet reads as empty (version 0); it only comes to
  // exist on the first save.
  async get(slug: string, viewer: PadViewer): Promise<PadView> {
    const pad = await this.prisma.pad.findUnique({
      where: { slug },
      select: PAD_SELECT,
    });
    return toView(slug, pad, viewer);
  }

  // Optimistic concurrency: only saves if nobody saved since baseVersion.
  // If someone saved, 409 with the current pad for the client to decide.
  async save(
    viewer: PadViewer,
    slug: string,
    dto: SavePadDto,
  ): Promise<PadView> {
    if (!viewer.userId && (await this.isBlockedSource(viewer.ipHash))) {
      throw new ForbiddenException('You cannot edit pads without an account.');
    }
    if (!viewer.userId && dto.content.length > PAD_ANON_MAX_CONTENT_LENGTH) {
      throw new BadRequestException(
        `Without an account a pad can have at most ${PAD_ANON_MAX_CONTENT_LENGTH} characters.`,
      );
    }
    const saved =
      dto.baseVersion === 0
        ? await this.createFirst(viewer, slug, dto.content)
        : await this.updateFrom(viewer, slug, dto);
    if (saved) return saved;

    const current = await this.get(slug, viewer);
    if (current.locked && !current.lockedByMe) {
      throw new ForbiddenException('This pad is locked.');
    }
    throw new ConflictException({
      message: 'This pad was changed by someone else.',
      current,
    });
  }

  // Locking: everyone keeps reading, only this account edits. A pad that does not
  // exist yet comes into existence (empty) already locked.
  async lock(userId: string, slug: string): Promise<PadView> {
    const viewer = { userId, ipHash: null };
    const { count } = await this.prisma.pad.updateMany({
      where: { slug, lockedById: null },
      data: { lockedById: userId, lockedAt: new Date() },
    });
    if (count === 0) {
      const existing = await this.get(slug, viewer);
      if (existing.locked && !existing.lockedByMe) {
        throw new ForbiddenException('This pad is locked by someone else.');
      }
      if (!existing.locked) {
        try {
          await this.prisma.pad.create({
            data: {
              slug,
              version: 1,
              updatedById: userId,
              lockedById: userId,
              lockedAt: new Date(),
            },
          });
        } catch (err) {
          if (!isUniqueViolation(err)) throw err;
          // Someone created it meanwhile: try to lock again.
          return this.lock(userId, slug);
        }
      }
    }
    return this.get(slug, viewer);
  }

  // Unlock: whoever locked it, or an admin (moderation).
  async unlock(userId: string, slug: string, isAdmin: boolean) {
    const { count } = await this.prisma.pad.updateMany({
      where: { slug, ...(isAdmin ? {} : { lockedById: userId }) },
      data: { lockedById: null, lockedAt: null },
    });
    if (count === 0) throw new NotFoundException('Pad not found.');
    return this.get(slug, { userId, ipHash: null });
  }

  // Called by the cron (RemindersService.run): deletes pads without edits for
  // PAD_EXPIRY_DAYS. Locked ones stay (they have an owner with an account).
  async deleteExpired(now = new Date()): Promise<number> {
    const { count } = await this.prisma.pad.deleteMany({
      where: {
        lockedById: null,
        updatedAt: { lt: new Date(now.getTime() - PAD_EXPIRY_MS) },
      },
    });
    return count;
  }

  private async createFirst(
    viewer: PadViewer,
    slug: string,
    content: string,
  ): Promise<PadView | null> {
    try {
      const pad = await this.prisma.pad.create({
        data: { slug, content, version: 1, ...this.authorFields(viewer) },
        select: PAD_SELECT,
      });
      return toView(slug, pad, viewer);
    } catch (err) {
      if (isUniqueViolation(err)) return null;
      throw err;
    }
  }

  private async updateFrom(
    viewer: PadViewer,
    slug: string,
    dto: SavePadDto,
  ): Promise<PadView | null> {
    // Locked by another account = does not save (0 rows, like a conflict; the
    // save distinguishes the two cases next).
    const lockFilter = viewer.userId
      ? { OR: [{ lockedById: null }, { lockedById: viewer.userId }] }
      : { lockedById: null };
    const { count } = await this.prisma.pad.updateMany({
      where: { slug, version: dto.baseVersion, ...lockFilter },
      data: {
        content: dto.content,
        version: { increment: 1 },
        ...this.authorFields(viewer),
      },
    });
    return count === 0 ? null : this.get(slug, viewer);
  }

  // Account: stores who; without account: only the IP hash.
  private authorFields(viewer: PadViewer) {
    return viewer.userId
      ? { updatedById: viewer.userId, updatedByIpHash: null }
      : { updatedById: null, updatedByIpHash: viewer.ipHash };
  }

  // Moderation: most recently changed pads, with who saved last
  // (account or IP hash). Admins only (the controller applies RolesGuard);
  // users never see who edited a pad.
  listRecentForAdmin() {
    return this.findPadsForAdmin({ take: ADMIN_PADS_PAGE_SIZE });
  }

  // Moderation: all pads, with search by name and pagination.
  async searchForAdmin(query: QueryAdminPadsDto) {
    const where: Prisma.PadWhereInput = query.q
      ? { slug: { contains: query.q } }
      : {};
    const [total, items] = await Promise.all([
      this.prisma.pad.count({ where }),
      this.findPadsForAdmin({
        where,
        skip: query.skip ?? 0,
        take: query.take ?? ADMIN_PADS_LIST_PAGE_SIZE,
      }),
    ]);
    return { total, items };
  }

  // Moderation: all blocked origins, most recent first, with the
  // number of pads whose last save came from each one.
  async listBlockedSourcesForAdmin(query: QueryBlockedSourcesDto) {
    const [total, rows] = await Promise.all([
      this.prisma.padBlockedSource.count(),
      this.prisma.padBlockedSource.findMany({
        orderBy: [{ createdAt: 'desc' }, { ipHash: 'asc' }],
        skip: query.skip ?? 0,
        take: query.take ?? ADMIN_BLOCKED_SOURCES_PAGE_SIZE,
        select: {
          ipHash: true,
          createdAt: true,
          blockedBy: { select: { id: true, name: true, email: true } },
        },
      }),
    ]);
    const grouped = rows.length
      ? await this.prisma.pad.groupBy({
          by: ['updatedByIpHash'],
          where: { updatedByIpHash: { in: rows.map((row) => row.ipHash) } },
          _count: { _all: true },
        })
      : [];
    const padCounts = new Map(
      grouped.map((row) => [row.updatedByIpHash, row._count._all]),
    );
    return {
      total,
      items: rows.map(({ createdAt, ...row }) => ({
        ...row,
        createdAt: createdAt.toISOString(),
        padCount: padCounts.get(row.ipHash) ?? 0,
      })),
    };
  }

  private async findPadsForAdmin(args: {
    where?: Prisma.PadWhereInput;
    skip?: number;
    take: number;
  }) {
    const pads = await this.prisma.pad.findMany({
      ...args,
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      select: {
        slug: true,
        content: true,
        updatedAt: true,
        updatedByIpHash: true,
        updatedBy: { select: { id: true, name: true, email: true } },
        lockedBy: { select: { id: true, name: true, email: true } },
      },
    });
    const hashes = pads
      .map((pad) => pad.updatedByIpHash)
      .filter((hash): hash is string => hash !== null);
    const blocked = new Set(
      (
        await this.prisma.padBlockedSource.findMany({
          where: { ipHash: { in: hashes } },
          select: { ipHash: true },
        })
      ).map((row) => row.ipHash),
    );
    return pads.map(({ content, updatedAt, ...pad }) => ({
      ...pad,
      sourceBlocked:
        pad.updatedByIpHash !== null && blocked.has(pad.updatedByIpHash),
      length: content.length,
      preview: content.slice(0, ADMIN_PAD_PREVIEW_LENGTH),
      updatedAt: updatedAt.toISOString(),
    }));
  }

  // Moderation: prevents an origin without account (IP hash) from saving pads.
  async blockSourceAsAdmin(ipHash: string, request: AdminRequestInfo) {
    await this.prisma.padBlockedSource.upsert({
      where: { ipHash },
      create: { ipHash, blockedById: request.adminId },
      update: {},
    });
    await this.securityLogs.recordEvent({
      type: SecurityEventType.ADMIN_PAD_SOURCE_BLOCKED,
      ip: request.ip,
      method: request.method,
      path: request.path,
      userAgent: request.userAgent,
      userId: request.adminId,
    });
    return { blocked: true };
  }

  async unblockSourceAsAdmin(ipHash: string) {
    await this.prisma.padBlockedSource.deleteMany({ where: { ipHash } });
    return { blocked: false };
  }

  private async isBlockedSource(ipHash: string | null): Promise<boolean> {
    if (!ipHash) return false;
    const blocked = await this.prisma.padBlockedSource.findUnique({
      where: { ipHash },
      select: { ipHash: true },
    });
    return blocked !== null;
  }

  async removeAsAdmin(slug: string, request: AdminRequestInfo) {
    const { count } = await this.prisma.pad.deleteMany({ where: { slug } });
    if (count === 0) throw new NotFoundException('Pad not found.');
    await this.securityLogs.recordEvent({
      type: SecurityEventType.ADMIN_PAD_DELETED,
      ip: request.ip,
      method: request.method,
      path: request.path,
      userAgent: request.userAgent,
      userId: request.adminId,
    });
    return { deleted: true };
  }
}
