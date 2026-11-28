import { Module } from '@nestjs/common';
import { StudySessionsService } from './study-sessions.service';
import { StudySessionsController } from './study-sessions.controller';
import { StreakFreezesService } from './streak-freezes.service';
import { StreakFreezesController } from './streak-freezes.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [StudySessionsController, StreakFreezesController],
  providers: [StudySessionsService, StreakFreezesService],
  // StudyPlanModule reuses getHeatmap() to prefer the time
  // blocks where the user historically studies best, instead of
  // duplicating the heatmap query there.
  exports: [StudySessionsService],
})
export class StudySessionsModule {}
