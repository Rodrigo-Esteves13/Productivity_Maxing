import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { PushCoreModule } from './push-core.module';
import { PushController } from './push.controller';

// PushService lives in PushCoreModule (a single instance, shared with
// AuthModule); this module only adds the controller and reexports the service for
// whoever already imported PushModule.
@Module({
  imports: [PrismaModule, AuthModule, PushCoreModule],
  controllers: [PushController],
  exports: [PushCoreModule],
})
export class PushModule {}
