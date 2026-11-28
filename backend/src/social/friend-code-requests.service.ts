import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SocialService, type CodeChangeRequestView } from './social.service';
import { MS_PER_DAY } from '../common/time.constants';

/** Requests in the last 30 days (any status): prevents requesting in a loop. */
const MAX_REQUESTS_PER_30_DAYS = 3;
const THIRTY_DAYS_MS = 30 * MS_PER_DAY;

// Stable codes so the frontend shows the right message (without depending on the
// message text).
export const CODE_REQUEST_PENDING = 'CODE_REQUEST_PENDING';
export const CODE_REQUEST_LIMIT = 'CODE_REQUEST_LIMIT';

export interface FriendCodeRequestAdminRow {
  id: string;
  reason: string;
  createdAt: string;
  user: { id: string; name: string | null; email: string };
}

// The friend code is not changed on its own: the user requests it (with a reason) and
// an admin decides. Approving generates the new code; the old one stops working, but
// existing friendships stay as they are.
@Injectable()
export class FriendCodeRequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly social: SocialService,
  ) {}

  async create(userId: string, reason: string): Promise<CodeChangeRequestView> {
    const pending = await this.prisma.friendCodeChangeRequest.findFirst({
      where: { userId, status: 'PENDING' },
      select: { id: true },
    });
    if (pending) {
      throw new ConflictException({
        code: CODE_REQUEST_PENDING,
        message: 'You already have a request waiting for an administrator.',
      });
    }
    const recent = await this.prisma.friendCodeChangeRequest.count({
      where: {
        userId,
        createdAt: { gte: new Date(Date.now() - THIRTY_DAYS_MS) },
      },
    });
    if (recent >= MAX_REQUESTS_PER_30_DAYS) {
      throw new ConflictException({
        code: CODE_REQUEST_LIMIT,
        message: 'You made too many requests recently. Try again later.',
      });
    }
    const row = await this.prisma.friendCodeChangeRequest.create({
      data: { userId, reason },
      select: { status: true, adminNote: true, createdAt: true },
    });
    return {
      status: row.status,
      adminNote: row.adminNote,
      createdAt: row.createdAt.toISOString(),
    };
  }

  /** Admin queue: pending only, oldest first. Limit of 200;
   * the frontend (FRIEND_CODE_QUEUE_LIMIT in socialService.ts) warns when
   * the queue reaches it (E-14). */
  async listPending(): Promise<FriendCodeRequestAdminRow[]> {
    const rows = await this.prisma.friendCodeChangeRequest.findMany({
      where: { status: 'PENDING' },
      orderBy: { createdAt: 'asc' },
      take: 200,
      select: {
        id: true,
        reason: true,
        createdAt: true,
        user: { select: { id: true, name: true, email: true } },
      },
    });
    return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
  }

  async decide(
    adminId: string,
    requestId: string,
    approve: boolean,
    note?: string,
  ): Promise<{ id: string; status: 'APPROVED' | 'REJECTED' }> {
    const request = await this.prisma.friendCodeChangeRequest.findFirst({
      where: { id: requestId, status: 'PENDING' },
      select: { id: true, userId: true },
    });
    if (!request) throw new NotFoundException('Request not found.');

    const status = approve ? 'APPROVED' : 'REJECTED';
    // Marks first (only if still PENDING): two admins clicking at the same
    // time do not rotate the code twice.
    const claimed = await this.prisma.friendCodeChangeRequest.updateMany({
      where: { id: request.id, status: 'PENDING' },
      data: {
        status,
        decidedAt: new Date(),
        decidedById: adminId,
        adminNote: note || null,
      },
    });
    if (claimed.count === 0) throw new NotFoundException('Request not found.');
    if (approve) await this.social.rotateFriendCode(request.userId);
    return { id: request.id, status };
  }
}
