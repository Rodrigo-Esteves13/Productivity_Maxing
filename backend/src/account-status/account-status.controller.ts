import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { AccountStatusService } from './account-status.service';
import { JwtBlockedAwareGuard } from '../auth/guards/jwt-blocked-aware-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-user.interface';

@ApiTags('Account status')
@Controller('account-status')
export class AccountStatusController {
  constructor(private readonly accountStatus: AccountStatusService) {}

  // Only consumer of this endpoint: AccountBlockedPage in the frontend, the
  // screen that replaces the whole app when the account is SUSPENDED/
  // BANNED. Uses JwtBlockedAwareGuard on purpose (see the comment there):
  // a normal session (JwtAuthGuard) would already reject this request with 401
  // before even getting here, which is exactly the problem this
  // endpoint exists to solve. Returns 200 even for an
  // ACTIVE account (nothing here is sensitive that the owner cannot see).
  @Get('me')
  @UseGuards(JwtBlockedAwareGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Gets the current status of the authenticated account, including any appeal already in flight',
  })
  getMyStatus(@CurrentUser() user: AuthenticatedUser) {
    return this.accountStatus.getMyStatus(user.id);
  }
}
