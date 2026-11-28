import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { PushService } from './push.service';

/**
 * Sole owner of PushService (only needs Prisma). Separate from PushModule
 * because that one imports AuthModule (the controller uses JwtAuthGuard) and
 * AuthModule also needs push (new device alert): previously
 * AuthModule registered its own PushService to escape the cycle, which
 * gave TWO instances (VAPID warning twice, and the in-memory dedupe of
 * notifyUserOnce split in two, possibly sending the same notification twice).
 * This module imports nothing from auth, so there is no cycle.
 */
@Module({
  imports: [PrismaModule],
  providers: [PushService],
  exports: [PushService],
})
export class PushCoreModule {}
