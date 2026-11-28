import { Module } from '@nestjs/common';
import { SecurityLogsController } from './security-logs.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { SecurityLogsCoreModule } from './security-logs-core.module';

@Module({
  imports: [PrismaModule, AuthModule, SecurityLogsCoreModule],
  controllers: [SecurityLogsController],
  // Re-exports SecurityLogsService (single instance, from
  // SecurityLogsCoreModule, shared with AuthModule) so that
  // LoggingThrottlerGuard (registered as APP_GUARD in AppModule)
  // can inject the service and write each block.
  exports: [SecurityLogsCoreModule],
})
export class SecurityLogsModule {}
