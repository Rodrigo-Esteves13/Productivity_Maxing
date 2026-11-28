import { Module } from '@nestjs/common';
import { ScheduleService } from './schedule.service';
import { ItineraryService } from './itinerary.service';
import { ScheduleController } from './schedule.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { MapsModule } from '../maps/maps.module';

@Module({
  imports: [PrismaModule, AuthModule, MapsModule],
  controllers: [ScheduleController],
  providers: [ScheduleService, ItineraryService],
  // StudyPlanModule needs to read class occurrences to compute
  // free time: exports the service instead of duplicating the query there.
  exports: [ScheduleService, ItineraryService],
})
export class ScheduleModule {}
