import { Module } from '@nestjs/common';
import { AreasService } from './areas.service';
import { AreasController } from './areas.controller';
import { AuthModule } from '../auth/auth.module';
import { SoftDeleteModule } from '../soft-delete/soft-delete.module';

@Module({
  imports: [AuthModule, SoftDeleteModule],
  controllers: [AreasController],
  providers: [AreasService],
})
export class AreasModule {}
