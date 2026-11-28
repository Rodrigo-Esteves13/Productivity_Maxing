import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHmac } from 'crypto';
import { safeEqual } from '../common/safe-equal.util';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from '../push/push.service';
import { pushDisplayName } from '../common/display-name.util';
import { SocialService, type SendRequestResult } from './social.service';
import { MAX_FRIENDS } from './social.constants';
import { MS_PER_DAY } from '../common/time.constants';

// Validity of the signed friendship link. After this the link still
// works, but as a normal request (the other person accepts).
export const FRIEND_LINK_TTL_MS = 7 * MS_PER_DAY;
const FRIENDS_PATH = '/social?tab=friends';

export interface FriendLink {
  code: string;
  expires: number;
  token: string;
}

export type FriendLinkStatus =
  'NONE' | 'FRIEND' | 'REQUESTED' | 'INCOMING' | 'SELF';

export interface FriendLinkPreview {
  person: { id: string; name: string | null; avatarUrl: string | null };
  status: FriendLinkStatus;
  /** Link still signed and valid: accepting makes you friends right away. */
  instant: boolean;
}

// Friendship links and requests by email (without a code).
//
// The link carries the friend code plus a signature with an expiry: whoever
// shared it gave consent, so opening and accepting makes the two
// friends without a further step. If the link leaks, it only works like that for 7 days;
// afterwards it is a normal request. The code alone (unsigned) is always just a
// request, as before.
//
// The request by email always answers the same, whether the account exists or not, so
// nobody can find out who has an account in the app.
@Injectable()
export class FriendLinksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly social: SocialService,
    private readonly push: PushService,
  ) {}

  async create(userId: string, now = Date.now()): Promise<FriendLink> {
    const code = await this.social.ensureFriendCode(userId);
    const expires = now + FRIEND_LINK_TTL_MS;
    return { code, expires, token: this.sign(code, expires) };
  }

  async preview(
    userId: string,
    code: string,
    expires?: number,
    token?: string,
  ): Promise<FriendLinkPreview> {
    const owner = await this.findOwner(userId, code);
    const status = await this.statusWith(userId, owner.id);
    return {
      person: { id: owner.id, name: owner.name, avatarUrl: owner.avatarUrl },
      status,
      instant: status !== 'SELF' && this.isValid(code, expires, token),
    };
  }

  async accept(
    userId: string,
    code: string,
    expires?: number,
    token?: string,
  ): Promise<SendRequestResult> {
    if (!this.isValid(code, expires, token)) {
      // Unsigned (or expired): a normal request.
      return this.social.sendRequest(userId, code);
    }
    const owner = await this.findOwner(userId, code);
    if (owner.id === userId) {
      throw new BadRequestException('You cannot add yourself.');
    }

    const existing = await this.prisma.friendship.findFirst({
      where: {
        OR: [
          { requesterId: userId, addresseeId: owner.id },
          { requesterId: owner.id, addresseeId: userId },
        ],
      },
      select: { id: true, status: true },
    });
    if (existing?.status === 'ACCEPTED') return { status: 'ACCEPTED' };

    // Friend limit on both sides, as in an accepted request.
    const counts = await Promise.all(
      [userId, owner.id].map((id) =>
        this.prisma.friendship.count({
          where: {
            status: 'ACCEPTED',
            OR: [{ requesterId: id }, { addresseeId: id }],
          },
        }),
      ),
    );
    if (counts.some((count) => count >= MAX_FRIENDS)) {
      throw new BadRequestException('Friend limit reached.');
    }

    const decidedAt = new Date();
    if (existing) {
      await this.prisma.friendship.update({
        where: { id: existing.id },
        data: { status: 'ACCEPTED', decidedAt },
      });
    } else {
      await this.prisma.friendship.create({
        data: {
          requesterId: owner.id,
          addresseeId: userId,
          status: 'ACCEPTED',
          decidedAt,
        },
      });
    }

    const me = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { name: true, email: true },
    });
    void this.push.notifyUser(owner.id, 'friendLinkJoined', {
      name: pushDisplayName(me),
      url: FRIENDS_PATH,
    });
    return { status: 'ACCEPTED' };
  }

  /**
   * Request to whoever has this email. Same response in every case (nonexistent
   * account, person who does not accept requests by email, block), except
   * for the sender's own limits, which reveal nothing about the other.
   */
  async requestByEmail(
    userId: string,
    email: string,
  ): Promise<{ status: 'SENT' }> {
    // Limits first, the same for any email (see assertCanSendRequests).
    await this.social.assertCanSendRequests(userId);
    const target = await this.prisma.user.findFirst({
      where: {
        email: { equals: email, mode: 'insensitive' },
        allowEmailFriendRequests: true,
        status: { not: 'BANNED' },
      },
      select: { id: true },
    });
    if (target && target.id !== userId) {
      try {
        await this.social.requestToUser(userId, target.id);
      } catch (error) {
        // Block between the two (404) or limit reached in the meantime (400):
        // looks the same as "does not exist", so the response never depends on the account.
        if (
          !(error instanceof NotFoundException) &&
          !(error instanceof BadRequestException)
        )
          throw error;
      }
    }
    return { status: 'SENT' };
  }

  async setAllowEmailRequests(
    userId: string,
    allow: boolean,
  ): Promise<{ allowEmailFriendRequests: boolean }> {
    await this.prisma.user.update({
      where: { id: userId },
      data: { allowEmailFriendRequests: allow },
    });
    return { allowEmailFriendRequests: allow };
  }

  private async findOwner(userId: string, code: string) {
    const owner = await this.prisma.user.findUnique({
      where: { friendCode: code },
      select: { id: true, name: true, avatarUrl: true, status: true },
    });
    if (!owner || owner.status === 'BANNED') {
      throw new NotFoundException('Friend link not found.');
    }
    if (owner.id !== userId) {
      const block = await this.prisma.userBlock.count({
        where: {
          OR: [
            { blockerId: owner.id, blockedId: userId },
            { blockerId: userId, blockedId: owner.id },
          ],
        },
      });
      if (block > 0) throw new NotFoundException('Friend link not found.');
    }
    return owner;
  }

  private async statusWith(
    userId: string,
    otherId: string,
  ): Promise<FriendLinkStatus> {
    if (otherId === userId) return 'SELF';
    const row = await this.prisma.friendship.findFirst({
      where: {
        OR: [
          { requesterId: userId, addresseeId: otherId },
          { requesterId: otherId, addresseeId: userId },
        ],
      },
      select: { status: true, requesterId: true },
    });
    if (!row) return 'NONE';
    if (row.status === 'ACCEPTED') return 'FRIEND';
    return row.requesterId === userId ? 'REQUESTED' : 'INCOMING';
  }

  private isValid(code: string, expires?: number, token?: string): boolean {
    if (!token || !expires || !Number.isFinite(expires)) return false;
    if (expires < Date.now() || expires > Date.now() + FRIEND_LINK_TTL_MS) {
      return false;
    }
    return safeEqual(this.sign(code, expires), token);
  }

  private sign(code: string, expires: number): string {
    return createHmac('sha256', this.signingSecret())
      .update(`${code}.${expires}`)
      .digest('base64url')
      .slice(0, 32);
  }

  // Derived from JWT_SECRET with its own label (same rule as the password and
  // verification links): never valid as a session, nor the other way around.
  private signingSecret(): string {
    const base = process.env.JWT_SECRET;
    if (!base) throw new Error('JWT_SECRET is not defined.');
    return createHmac('sha256', base).update('friend-link-v1').digest('hex');
  }
}
