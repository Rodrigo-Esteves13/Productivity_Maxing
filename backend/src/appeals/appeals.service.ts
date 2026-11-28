import {
  Injectable,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from '../users/users.service';
import { AccountStatusService } from '../account-status/account-status.service';
import { AppealResolution, Prisma, UserStatus } from '@prisma/client';
import { CreateAppealDto } from './dto/create-appeal.dto';
import { ResolveAppealDto } from './dto/resolve-appeal.dto';
import { QueryAppealsDto } from './dto/query-appeals.dto';

const APPEAL_ADMIN_SELECT = {
  id: true,
  message: true,
  statusAtSubmission: true,
  reasonAtSubmission: true,
  createdAt: true,
  resolution: true,
  resolutionNote: true,
  resolvedAt: true,
  resolvedBy: { select: { id: true, name: true, email: true } },
  user: { select: { id: true, name: true, email: true } },
} as const;

@Injectable()
export class AppealsService {
  constructor(
    private readonly prisma: PrismaService,
    // Reused only for "approve" (see resolve() below):
    // reactivateUser() already handles status/cache/statusReason, avoids
    // duplicating that logic here.
    private readonly usersService: UsersService,
    // Single source of the 3 appeals/cooldown limit, see
    // AccountStatusService.getAppealAvailability, also used by
    // AccountStatusController to show the same thing on screen.
    private readonly accountStatus: AccountStatusService,
  ) {}

  /**
   * Only reachable via JwtBlockedAwareGuard (see the comment there): the
   * JWT/appealToken itself already guarantees that "userId" is who it says it is. The
   * validation of "the account really is blocked" and of "there is no
   * pending appeal already" is done here, not trusted to the frontend.
   */
  async create(userId: string, dto: CreateAppealDto) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        status: true,
        statusReason: true,
        suspendedUntil: true,
        statusUpdatedAt: true,
      },
    });

    if (user.status === UserStatus.ACTIVE) {
      throw new ConflictException('Your account is not currently restricted.');
    }

    const pending = await this.prisma.userAppeal.findFirst({
      where: { userId, resolvedAt: null },
      select: { id: true },
    });
    if (pending) {
      throw new ConflictException(
        'You already have a pending appeal. Please wait for it to be reviewed.',
      );
    }

    const availability = await this.accountStatus.getAppealAvailability(
      userId,
      user,
    );
    if (availability.appealsExhausted) {
      throw new ConflictException(
        `You've used all ${availability.maxAppeals} appeals available for this ${
          user.status === UserStatus.BANNED ? 'ban' : 'suspension'
        }.`,
      );
    }
    if (
      availability.nextAppealAllowedAt &&
      availability.nextAppealAllowedAt.getTime() > Date.now()
    ) {
      throw new ConflictException(
        `You can submit your final appeal starting ${availability.nextAppealAllowedAt.toISOString()}.`,
      );
    }

    return this.prisma.userAppeal.create({
      data: {
        userId,
        message: dto.message,
        statusAtSubmission: user.status,
        reasonAtSubmission: user.statusReason,
      },
      select: { id: true, createdAt: true },
    });
  }

  /**
   * ADMIN only, see the guard in the controller. Newest first,
   * paginated by skip/take (same pattern as SecurityLogsService.findAll,
   * including the count in a single transaction so the total is never
   * out of sync with the returned page under concurrency).
   */
  async findAll(query: QueryAppealsDto) {
    const where: Prisma.UserAppealWhereInput =
      query.status !== 'all' ? { resolvedAt: null } : {};

    const [total, appeals] = await this.prisma.$transaction([
      this.prisma.userAppeal.count({ where }),
      this.prisma.userAppeal.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: query.skip ?? 0,
        take: query.take ?? 25,
        select: APPEAL_ADMIN_SELECT,
      }),
    ]);

    return { total, skip: query.skip ?? 0, take: query.take ?? 25, appeals };
  }

  /**
   * ADMIN only. APPROVED reuses UsersService.reactivateUser (same
   * effect as the "Reactivate" button in the Users panel), never duplicate
   * that logic here. DENIED only records the decision; the account stays
   * blocked as it was, and the person can submit a new appeal
   * later, subject to the limit/cooldown of
   * AccountStatusService.getAppealAvailability (see create() above).
   */
  async resolve(adminId: string, appealId: string, dto: ResolveAppealDto) {
    const appeal = await this.prisma.userAppeal.findUnique({
      where: { id: appealId },
      select: { userId: true },
    });
    if (!appeal) {
      throw new NotFoundException('Appeal not found.');
    }

    // One transaction: marking the appeal as resolved and (if approved)
    // reactivating the account either both happen or neither does. Before, these were two
    // consecutive requests: if the second failed, the account stayed reactivated
    // with the appeal still pending. The updateMany with resolvedAt: null
    // also closes the race of two admins resolving the same appeal.
    const resolved = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.userAppeal.updateMany({
        where: { id: appealId, resolvedAt: null },
        data: {
          resolution: dto.resolution,
          resolutionNote: dto.resolutionNote,
          resolvedAt: new Date(),
          resolvedByUserId: adminId,
        },
      });
      if (count === 0) {
        throw new ConflictException('This appeal has already been resolved.');
      }

      if (dto.resolution === AppealResolution.APPROVED) {
        await tx.user.update({
          where: { id: appeal.userId },
          data: this.usersService.buildReactivationData(adminId),
          select: { id: true },
        });
      }

      return tx.userAppeal.findUniqueOrThrow({
        where: { id: appealId },
        select: APPEAL_ADMIN_SELECT,
      });
    });

    // In-memory ban/suspend cache: only after the commit, so the account is never
    // unblocked in the cache if the transaction had failed.
    if (dto.resolution === AppealResolution.APPROVED) {
      this.accountStatus.clearBlocked(appeal.userId);
    }
    return resolved;
  }
}
