import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FeedbackResolution, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from '../push/push.service';
import {
  CreateFeedbackDto,
  UpdateOwnFeedbackDto,
  UserReplyFeedbackDto,
} from './dto/create-feedback.dto';
import { ReplyFeedbackDto } from './dto/moderate-feedback.dto';
import { QueryFeedbackDto } from './dto/query-feedback.dto';
import { isNotFound } from '../common/prisma-errors';
import {
  FEEDBACK_PAGE_SIZE,
  SELF_MUTE_MESSAGE,
  type FeedbackStatusFilter,
} from './feedback.constants';

// Same as FEEDBACK_LIST_LIMIT in the frontend (feedbackService.ts, E-14).
export const FEEDBACK_LIST_LIMIT = 300;
export const MY_FEEDBACK_LIMIT = 100;
// Where the author reads the replies (push notification link).
export const MY_FEEDBACK_PATH = '/my-feedback';
// Notification title: start of the original message, so the author knows which one.
const PUSH_TITLE_PREVIEW_LENGTH = 60;

const ADMIN_SELECT = {
  id: true,
  category: true,
  rating: true,
  message: true,
  language: true,
  page: true,
  createdAt: true,
  isResolved: true,
  resolution: true,
  adminReply: true,
  repliedAt: true,
  userReply: true,
  userRepliedAt: true,
  user: {
    select: {
      id: true,
      name: true,
      email: true,
      status: true,
      feedbackMutedAt: true,
    },
  },
} satisfies Prisma.FeedbackSelect;

// The author only sees their own feedback and the reply, nothing about who moderated.
const OWN_SELECT = {
  id: true,
  category: true,
  message: true,
  createdAt: true,
  isResolved: true,
  resolution: true,
  adminReply: true,
  repliedAt: true,
  userReply: true,
  userRepliedAt: true,
} satisfies Prisma.FeedbackSelect;

type FeedbackPushKey = 'feedbackReplied' | 'feedbackRejected';

// `userReply` answers one specific admin reply. A new (or edited) admin reply
// starts a new round: the previous answer is cleared, so "has a userReply"
// always means "answered the current admin reply".
function newAdminReply(text: string) {
  return {
    adminReply: text,
    repliedAt: new Date(),
    userReply: null,
    userRepliedAt: null,
  };
}

@Injectable()
export class FeedbackService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushService,
  ) {}

  async create(userId: string, dto: CreateFeedbackDto) {
    await this.assertNotMuted(userId);
    // Only the path part (no query string or fragment): never store
    // tokens/ids that appear in the URL.
    const page = dto.page ? dto.page.split(/[?#]/)[0].slice(0, 200) : null;
    const created = await this.prisma.feedback.create({
      data: {
        userId,
        category: dto.category,
        rating: dto.rating ?? null,
        message: dto.message.trim(),
        language: (dto.language ?? 'en').slice(0, 10),
        page,
      },
      select: { id: true },
    });
    return { id: created.id };
  }

  /** What the user themselves sent, with the admin replies. */
  listMine(userId: string) {
    return this.prisma.feedback.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: MY_FEEDBACK_LIMIT,
      select: OWN_SELECT,
    });
  }

  /** Deletes a feedback of its own author (never of another). */
  async deleteMine(userId: string, id: string) {
    const { count } = await this.prisma.feedback.deleteMany({
      where: { id, userId },
    });
    if (count === 0) throw new NotFoundException('Feedback not found.');
    return { id };
  }

  /** O autor corrige o texto enquanto ninguem respondeu nem fechou. */
  async updateMine(userId: string, id: string, dto: UpdateOwnFeedbackDto) {
    await this.assertNotMuted(userId);
    const message = dto.message.trim();
    // Conditions on the update itself: a reply made in the meantime always wins.
    const { count } = await this.prisma.feedback.updateMany({
      where: {
        id,
        userId,
        isResolved: false,
        resolution: null,
        adminReply: null,
      },
      data: { message },
    });
    if (count > 0) return { id, message };
    const own = await this.prisma.feedback.count({ where: { id, userId } });
    if (own === 0) throw new NotFoundException('Feedback not found.');
    throw new ConflictException(
      'This feedback was already answered or closed.',
    );
  }

  /**
   * The author answers the admin reply (sending again edits the answer). Does
   * not reopen or change the status.
   */
  async replyAsAuthor(userId: string, id: string, dto: UserReplyFeedbackDto) {
    await this.assertNotMuted(userId);
    const data = { userReply: dto.message.trim(), userRepliedAt: new Date() };
    const { count } = await this.prisma.feedback.updateMany({
      where: { id, userId, adminReply: { not: null } },
      data,
    });
    if (count > 0) return { id, ...data };
    const own = await this.prisma.feedback.count({ where: { id, userId } });
    if (own === 0) throw new NotFoundException('Feedback not found.');
    throw new ConflictException('This feedback has no reply to answer yet.');
  }

  /** Admin: most recent first; unresolved before. */
  list() {
    // Fixed limit; the frontend warns when the list reaches it (E-14).
    return this.prisma.feedback.findMany({
      orderBy: [{ isResolved: 'asc' }, { createdAt: 'desc' }],
      take: FEEDBACK_LIST_LIMIT,
      select: ADMIN_SELECT,
    });
  }

  /**
   * Admin: server-side filtered page. `counts` counts by status with the
   * other filters applied; `languages` are all the languages received.
   */
  async listPage(query: QueryFeedbackDto) {
    const term = query.q?.trim();
    const contains = { contains: term, mode: 'insensitive' as const };
    const base: Prisma.FeedbackWhereInput = {
      ...(query.category ? { category: query.category } : {}),
      ...(query.language ? { language: query.language } : {}),
      ...(term
        ? {
            OR: [
              { message: contains },
              { adminReply: contains },
              { userReply: contains },
              { page: contains },
              { user: { name: contains } },
              { user: { email: contains } },
            ],
          }
        : {}),
    };
    const status = query.status ?? 'all';
    const byStatus: Record<FeedbackStatusFilter, Prisma.FeedbackWhereInput> = {
      open: { isResolved: false },
      closed: { isResolved: true },
      answered: { userReply: { not: null } },
      all: {},
    };
    const [items, open, closed, answered, languages] = await Promise.all([
      this.prisma.feedback.findMany({
        where: { ...base, ...byStatus[status] },
        orderBy: [{ isResolved: 'asc' }, { createdAt: 'desc' }, { id: 'asc' }],
        skip: query.skip ?? 0,
        take: query.take ?? FEEDBACK_PAGE_SIZE,
        select: ADMIN_SELECT,
      }),
      this.prisma.feedback.count({ where: { ...base, ...byStatus.open } }),
      this.prisma.feedback.count({ where: { ...base, ...byStatus.closed } }),
      this.prisma.feedback.count({ where: { ...base, ...byStatus.answered } }),
      this.prisma.feedback.findMany({
        distinct: ['language'],
        orderBy: { language: 'asc' },
        select: { language: true },
      }),
    ]);
    const counts = { open, closed, answered, all: open + closed };
    return {
      total: counts[status],
      items,
      counts,
      languages: languages.map((row) => row.language),
    };
  }

  setResolved(id: string, isResolved: boolean) {
    return this.update(id, {
      isResolved,
      resolution: isResolved ? FeedbackResolution.DONE : null,
    });
  }

  async reply(id: string, dto: ReplyFeedbackDto) {
    const data: Prisma.FeedbackUpdateInput = newAdminReply(dto.message.trim());
    if (dto.resolve) {
      data.isResolved = true;
      data.resolution = FeedbackResolution.DONE;
    }
    const updated = await this.update(id, data);
    this.notifyAuthor(updated, 'feedbackReplied');
    return updated;
  }

  async reject(id: string, reason?: string) {
    const trimmed = reason?.trim();
    const updated = await this.update(id, {
      isResolved: true,
      resolution: FeedbackResolution.REJECTED,
      ...(trimmed ? newAdminReply(trimmed) : {}),
    });
    this.notifyAuthor(updated, 'feedbackRejected');
    return updated;
  }

  /** Blocks (or re-allows) a user from sending feedback. */
  async setMuted(adminId: string, userId: string, muted: boolean) {
    if (adminId === userId) throw new ForbiddenException(SELF_MUTE_MESSAGE);
    const result = await this.prisma.user.updateMany({
      where: { id: userId },
      data: { feedbackMutedAt: muted ? new Date() : null },
    });
    if (result.count === 0) throw new NotFoundException('User not found.');
    return { userId, muted };
  }

  private async assertNotMuted(userId: string) {
    const author = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { feedbackMutedAt: true },
    });
    if (author?.feedbackMutedAt) {
      throw new ForbiddenException('You cannot send feedback right now.');
    }
  }

  private async update(id: string, data: Prisma.FeedbackUpdateInput) {
    try {
      return await this.prisma.feedback.update({
        where: { id },
        data,
        select: ADMIN_SELECT,
      });
    } catch (error) {
      if (isNotFound(error)) {
        throw new NotFoundException('Feedback not found.');
      }
      throw error;
    }
  }

  // Without an author (deleted account) there is nobody to notify. A failed push
  // never breaks moderation (notifyUser already swallows errors).
  private notifyAuthor(
    feedback: { message: string; user: { id: string } | null },
    key: FeedbackPushKey,
  ) {
    if (!feedback.user) return;
    void this.push.notifyUser(feedback.user.id, key, {
      title: feedback.message.slice(0, PUSH_TITLE_PREVIEW_LENGTH),
      url: MY_FEEDBACK_PATH,
    });
  }
}
