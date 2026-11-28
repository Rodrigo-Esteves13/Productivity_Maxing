import { Module } from '@nestjs/common';
import { UsersService } from './users.service';
import { UsersController } from './users.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { AccountStatusModule } from '../account-status/account-status.module';

@Module({
  // AuthModule imported to inject AuthService (we reuse
  // deleteAccount() in UsersService remove(), instead of duplicating the
  // Supabase Auth/Storage/cascade cleanup logic here).
  // AuthModule does not import UsersModule, so there is no circular
  // dependency. AccountStatusModule is the shared place where the
  // ban/suspend cache read by JwtStrategy lives (see the comment there).
  imports: [PrismaModule, AuthModule, AccountStatusModule],
  controllers: [UsersController],
  providers: [UsersService],
  // Exported so AppealsModule can reuse reactivateUser() when
  // approving an appeal (see appeals.module.ts). Still creates no
  // cycle, nothing here imports AppealsModule.
  exports: [UsersService],
})
export class UsersModule {}
