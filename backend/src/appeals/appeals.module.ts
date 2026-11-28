import { Module } from '@nestjs/common';
import { AppealsController } from './appeals.controller';
import { AppealsService } from './appeals.service';
import { PrismaModule } from '../prisma/prisma.module';
import { UsersModule } from '../users/users.module';
import { AccountStatusModule } from '../account-status/account-status.module';

@Module({
  // UsersModule only to reuse UsersService.reactivateUser() on
  // approve (see AppealsService.resolve), it needs to export
  // UsersService (see users.module.ts). AccountStatusModule for the
  // 3 appeals/cooldown rule (getAppealAvailability), shared with
  // AccountStatusController, see the comment there. No cycle: neither
  // UsersModule nor AccountStatusModule imports AppealsModule.
  imports: [PrismaModule, UsersModule, AccountStatusModule],
  controllers: [AppealsController],
  providers: [AppealsService],
})
export class AppealsModule {}
