import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { User, UserStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AccountStatusService } from '../../account-status/account-status.service';
import { AppealTokenPayload } from '../interfaces/jwt-payload.interface';

// "Can this account sign in?" rules shared by password login and OAuth (both
// converge here before issuing a JWT).
@Injectable()
export class AccountGuardService {
  private readonly logger = new Logger(AccountGuardService.name);

  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private accountStatus: AccountStatusService,
  ) {}

  /**
   * Blocks login (password and OAuth both converge on syncLocalUser) for a banned
   * account or one still within the suspension period. Unlike JwtStrategy (which
   * can only rely on the cache for performance reasons), here it is worth fixing
   * an expired suspension in the DB right away - it is a rare path, not a normal
   * authenticated request.
   */
  assertAccountIsUsable(user: User): void {
    if (user.status === UserStatus.BANNED) {
      throw new UnauthorizedException(this.accountBlockedResponse(user));
    }
    if (user.status === UserStatus.SUSPENDED) {
      if (user.suspendedUntil && user.suspendedUntil.getTime() <= Date.now()) {
        this.prisma.user
          .update({
            where: { id: user.id },
            data: {
              status: UserStatus.ACTIVE,
              suspendedUntil: null,
              statusReason: null,
              statusUpdatedAt: new Date(),
              statusUpdatedByUserId: null,
            },
          })
          .then(() => this.accountStatus.clearBlocked(user.id))
          .catch((err: unknown) =>
            this.logger.warn(
              `Could not auto-reactivate ${user.id}: ${err instanceof Error ? err.message : String(err)}`,
            ),
          );
        return;
      }
      throw new UnauthorizedException(this.accountBlockedResponse(user));
    }
  }

  /**
   * Structured error body shared by the two login rejection points above (banned
   * / suspended still within the term). The "code" (same pattern as
   * MaintenanceGuard/MAINTENANCE_MODE) is what the axios interceptor in the
   * frontend uses to tell this apart from any 401 and show AccountBlockedPage
   * instead of the login form.
   *
   * appealToken: separate token (see AppealTokenPayload), 15 minutes, that lets
   * the person see their own status (GET /account-status/me) and submit an
   * appeal (POST /appeals) via "Authorization: Bearer" WITHOUT any normal
   * session - it only gets to this point because the login itself FAILED, there
   * is no cookie to reuse. See JwtBlockedAwareStrategy for the details of why
   * this never serves any other route.
   */
  private accountBlockedResponse(user: User) {
    const appealPayload: AppealTokenPayload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      purpose: 'appeal',
    };
    return {
      code: 'ACCOUNT_BLOCKED' as const,
      message:
        user.status === UserStatus.BANNED
          ? 'This account has been banned.'
          : `This account is suspended until ${user.suspendedUntil?.toLocaleDateString() ?? 'an unknown date'}.`,
      appealToken: this.jwtService.sign(appealPayload, { expiresIn: '15m' }),
    };
  }
}
