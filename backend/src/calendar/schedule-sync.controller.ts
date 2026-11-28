import {
  Body,
  Controller,
  Delete,
  Get,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-user.interface';
import { ScheduleSyncService } from './schedule-sync.service';
import {
  DEFAULT_SYNC_DAYS,
  ScheduleSyncDto,
  ScheduleSyncPreviewQueryDto,
} from './dto/schedule-sync.dto';
import {
  SCHEDULE_SYNC_PREVIEW_PER_MINUTE,
  SCHEDULE_SYNC_WRITE_PER_MINUTE,
} from './schedule-sync.constants';
import { perMinute } from '../common/throttle.util';

@ApiTags('Calendar')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('calendar/schedule')
export class ScheduleSyncController {
  constructor(private readonly scheduleSyncService: ScheduleSyncService) {}

  // Read only: shows what a sync would do, without touching Google Calendar.
  @Get('preview')
  @Throttle(perMinute(SCHEDULE_SYNC_PREVIEW_PER_MINUTE))
  @ApiOperation({
    summary:
      'Counts of events a sync would add, update and remove. Writes nothing.',
  })
  @ApiQuery({ name: 'days', required: false, example: 7 })
  preview(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ScheduleSyncPreviewQueryDto,
  ) {
    return this.scheduleSyncService.preview(user.id, query.days);
  }

  @Post('sync')
  @Throttle(perMinute(SCHEDULE_SYNC_WRITE_PER_MINUTE))
  @ApiOperation({
    summary:
      'Sends classes, work shifts, travel and suggested study blocks to Google Calendar. Only touches events this app created.',
  })
  sync(@CurrentUser() user: AuthenticatedUser, @Body() dto: ScheduleSyncDto) {
    return this.scheduleSyncService.sync(
      user.id,
      dto.days ?? DEFAULT_SYNC_DAYS,
    );
  }

  @Delete()
  @Throttle(perMinute(SCHEDULE_SYNC_WRITE_PER_MINUTE))
  @ApiOperation({
    summary:
      'Removes every event this app created in Google Calendar (never your own events).',
  })
  removeAll(@CurrentUser() user: AuthenticatedUser) {
    return this.scheduleSyncService.removeAll(user.id);
  }
}
