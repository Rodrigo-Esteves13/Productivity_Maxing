import { Module } from '@nestjs/common';
import { BannedIpsService } from './banned-ips.service';
import { BannedIpsController } from './banned-ips.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [BannedIpsController],
  providers: [BannedIpsService],
  // BannedIpGuard (common/guards) needs this for the O(1) in-memory
  // check on every request. See app.module.ts.
  exports: [BannedIpsService],
})
export class BannedIpsModule {}
