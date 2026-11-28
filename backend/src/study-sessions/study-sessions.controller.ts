import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Res,
  HttpCode,
  HttpStatus,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { StudySessionsService } from './study-sessions.service';
import { StartStudySessionDto } from './dto/start-study-session.dto';
import { StopStudySessionDto } from './dto/stop-study-session.dto';
import { CreateManualSessionDto } from './dto/create-manual-session.dto';
import { UpdateStudySessionDto } from './dto/update-study-session.dto';
import { HeartbeatStudySessionDto } from './dto/heartbeat-study-session.dto';
import { DistractionStatsQueryDto } from './dto/distraction-stats-query.dto';
import {
  DailyTotalsQueryDto,
  HistoryQueryDto,
} from './dto/session-days-query.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-user.interface';
import { perMinute } from '../common/throttle.util';
import {
  STUDY_SESSION_DISTRACTIONS_PER_MINUTE,
  STUDY_SESSION_HEARTBEATS_PER_MINUTE,
  STUDY_SESSION_STATS_PER_MINUTE,
  STUDY_SESSION_WRITES_PER_MINUTE,
} from './study-sessions.constants';

@ApiTags('Focus')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('study-sessions')
export class StudySessionsController {
  constructor(private readonly studySessionsService: StudySessionsService) {}

  @Post('start')
  start(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: StartStudySessionDto,
  ) {
    return this.studySessionsService.start(user.id, dto);
  }

  @Post('manual')
  @Throttle(perMinute(STUDY_SESSION_WRITES_PER_MINUTE))
  createManual(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateManualSessionDto,
  ) {
    return this.studySessionsService.createManual(user.id, dto);
  }

  @Get('history')
  getHistory(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: HistoryQueryDto,
  ) {
    return this.studySessionsService.history(user.id, query.days);
  }

  @Patch(':id/stop')
  stop(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: StopStudySessionDto,
  ) {
    return this.studySessionsService.stop(user.id, id, dto);
  }

  // Kept under the normal auth + CSRF guards (no @SkipCsrf here) -
  // unlike TelemetryController's routes, this one DOES mutate a specific
  // user's own session, so the double-submit check stays meaningful.
  // Throttled independently of the global default: a live session pings
  // this once a minute (see HEARTBEAT_INTERVAL_MS in
  // StudySessionProvider.tsx), so 10/min per user is already generous
  // headroom, not a tight limit.
  @Post(':id/heartbeat')
  @Throttle(perMinute(STUDY_SESSION_HEARTBEATS_PER_MINUTE))
  heartbeat(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: HeartbeatStudySessionDto,
  ) {
    return this.studySessionsService.heartbeat(user.id, id, dto);
  }

  // "Got distracted": +1 on the active session. Each click is a request; 60/min
  // is enough for real use and stops scripts.
  @Post(':id/distraction')
  @HttpCode(HttpStatus.OK)
  @Throttle(perMinute(STUDY_SESSION_DISTRACTIONS_PER_MINUTE))
  recordDistraction(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.studySessionsService.recordDistraction(user.id, id);
  }

  // Without an active session responds 204 (no body) instead of 200 with an empty body
  // and no Content-Type: Firefox tried to read that empty body as XML and
  // wrote "XML Parsing Error: no root element found" in the console.
  @Get('active')
  async getActive(
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    const session = await this.studySessionsService.getActive(user.id);
    if (!session) {
      res.status(HttpStatus.NO_CONTENT);
      return;
    }
    return session;
  }

  @Get('heatmap')
  getHeatmap(@CurrentUser() user: AuthenticatedUser) {
    return this.studySessionsService.getHeatmap(user.id);
  }

  @Get('time-by-area')
  @Throttle(perMinute(STUDY_SESSION_STATS_PER_MINUTE))
  getTimeByArea(@CurrentUser() user: AuthenticatedUser) {
    return this.studySessionsService.getTimeByArea(user.id);
  }

  @Get('daily-totals')
  getDailyTotals(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: DailyTotalsQueryDto,
  ) {
    return this.studySessionsService.getDailyTotals(user.id, query.days);
  }

  @Get('distraction-stats')
  @Throttle(perMinute(STUDY_SESSION_STATS_PER_MINUTE))
  @ApiOperation({
    summary:
      'Distractions per hour of focus, by hour of day (Lisbon), Area and task effort, over the last N days. Buckets under the minimum sample are flagged lowSample.',
  })
  getDistractionStats(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: DistractionStatsQueryDto,
  ) {
    return this.studySessionsService.getDistractionStats(user.id, query.days);
  }

  @Get('streak')
  getStreak(@CurrentUser() user: AuthenticatedUser) {
    return this.studySessionsService.getStreak(user.id);
  }

  @Patch(':id')
  @Throttle(perMinute(STUDY_SESSION_WRITES_PER_MINUTE))
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateStudySessionDto,
  ) {
    return this.studySessionsService.update(user.id, id, dto);
  }

  @Delete(':id')
  @Throttle(perMinute(STUDY_SESSION_WRITES_PER_MINUTE))
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.studySessionsService.remove(user.id, id);
  }
}
