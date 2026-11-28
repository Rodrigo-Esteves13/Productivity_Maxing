import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { SecurityLogsService } from './security-logs.service';

/**
 * Single owner of SecurityLogsService (only needs Prisma). Separate from
 * SecurityLogsModule because that one imports AuthModule (the controller uses the
 * auth guards) and AuthModule also writes SecurityLogs (refresh token
 * reuse): previously AuthModule registered its own service to
 * avoid the cycle, which produced TWO instances. This module imports nothing
 * from auth, so there is no cycle.
 */
@Module({
  imports: [PrismaModule],
  providers: [SecurityLogsService],
  exports: [SecurityLogsService],
})
export class SecurityLogsCoreModule {}
