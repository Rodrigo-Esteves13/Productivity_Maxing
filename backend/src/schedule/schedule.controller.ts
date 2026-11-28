import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ScheduleService } from './schedule.service';
import { CreateClassDto, UpdateClassDto } from './dto/class-input.dto';
import { ImportScheduleDto } from './dto/import-schedule.dto';
import { EctsWorkloadQueryDto } from './dto/ects-workload-query.dto';
import { EstimateCommuteDto } from './dto/estimate-commute.dto';
import {
  SetAttendanceDto,
  SetClassCancelledDto,
} from './dto/set-attendance.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-user.interface';
import { perMinute } from '../common/throttle.util';
import { DateRangeQueryDto } from '../common/dto/date-range-query.dto';
import { isRealDateKey, parseDateKey } from '../common/date-key.util';
import {
  SCHEDULE_CLASS_WRITES_PER_MINUTE,
  SCHEDULE_COMMUTE_PER_MINUTE,
  SCHEDULE_IMPORT_PER_MINUTE,
} from './schedule.constants';

@ApiTags('Schedule')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('schedule')
export class ScheduleController {
  constructor(private readonly scheduleService: ScheduleService) {}

  // The .ics is parsed on the client (see utils/parseIcsSchedule.ts in the
  // frontend). The backend only receives structured rows, same pattern
  // as POST /tasks/import. Tighter throttle than the default because
  // this can trigger up to ~1000 upserts at once (see
  // ImportScheduleDto), the same care already present in the task import.
  @Post('import')
  @Throttle(perMinute(SCHEDULE_IMPORT_PER_MINUTE))
  @ApiOperation({
    summary:
      'Bulk-upserts class occurrences parsed client-side from a .ics export. Upserted by [userId, externalUid] - safe to re-run with an overlapping or newer export.',
  })
  importSchedule(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ImportScheduleDto,
  ) {
    return this.scheduleService.importOccurrences(user.id, dto);
  }

  @Get()
  @ApiOperation({
    summary: 'Lists class occurrences between two dates (inclusive).',
  })
  @ApiQuery({ name: 'from', example: '2026-09-14' })
  @ApiQuery({ name: 'to', example: '2026-09-20' })
  findRange(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: DateRangeQueryDto,
  ) {
    // The grid also shows cancelled classes (struck through).
    return this.scheduleService.findRange(
      user.id,
      parseDateKey(query.from),
      parseDateKey(query.to),
      { includeCancelled: true },
    );
  }

  // Literal before any route with :id (same rule as the rest of the app).
  // `to` is capped at today (in the service): future classes have no attendance yet.
  @Get('attendance')
  @ApiOperation({
    summary:
      'Attendance per subject (attended / missed / not marked) for classes between from and to, never past today.',
  })
  @ApiQuery({ name: 'from', example: '2026-09-14' })
  @ApiQuery({ name: 'to', example: '2027-01-31' })
  attendanceSummary(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: DateRangeQueryDto,
  ) {
    return this.scheduleService.attendanceSummary(
      user.id,
      parseDateKey(query.from),
      parseDateKey(query.to),
    );
  }

  // Literal before any route with :id. Same cap at today as
  // /attendance: future classes have not been held yet.
  @Get('study-vs-class')
  @ApiOperation({
    summary:
      'Study time per course vs class time held between from and to (never past today), plus timetable subjects not linked to a course.',
  })
  @ApiQuery({ name: 'from', example: '2026-09-14' })
  @ApiQuery({ name: 'to', example: '2027-01-31' })
  studyVsClass(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: DateRangeQueryDto,
  ) {
    return this.scheduleService.studyVsClass(
      user.id,
      parseDateKey(query.from),
      parseDateKey(query.to),
    );
  }

  // Literal before any route with :id. `to` is capped at today (Lisbon)
  // in the service.
  @Get('ects-workload')
  @ApiOperation({
    summary:
      'Class and study minutes per course with ECTS credits between from and to (never past today), plus timetable subjects not linked to a course.',
  })
  ectsWorkload(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: EctsWorkloadQueryDto,
  ) {
    return this.scheduleService.ectsWorkload(
      user.id,
      query.from,
      query.to,
      query.periodId,
    );
  }

  @Patch(':id/attendance')
  @ApiOperation({
    summary:
      'Marks a class as attended (true), missed (false) or not marked (null).',
  })
  setAttendance(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetAttendanceDto,
  ) {
    return this.scheduleService.setAttendance(user.id, id, dto.attended);
  }

  @Patch(':id/cancelled')
  @ApiOperation({
    summary:
      'Marks a class as cancelled (teacher absent) or back to normal. Cancelled classes keep showing struck through but free the time.',
  })
  setCancelled(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetClassCancelledDto,
  ) {
    return this.scheduleService.setCancelled(user.id, id, dto.cancelled);
  }

  // Literal before the routes with :id.
  @Post('class')
  @Throttle(perMinute(SCHEDULE_CLASS_WRITES_PER_MINUTE))
  @ApiOperation({ summary: 'Creates one class by hand (no .ics needed).' })
  createClass(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateClassDto,
  ) {
    return this.scheduleService.createClass(user.id, dto);
  }

  @Patch(':id')
  @Throttle(perMinute(SCHEDULE_CLASS_WRITES_PER_MINUTE))
  @ApiOperation({ summary: 'Edits one class (subject, day, time, room).' })
  updateClass(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateClassDto,
  ) {
    return this.scheduleService.updateClass(user.id, id, dto);
  }

  @Delete(':id')
  @Throttle(perMinute(SCHEDULE_CLASS_WRITES_PER_MINUTE))
  @ApiOperation({ summary: 'Deletes one class.' })
  deleteClass(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.scheduleService.deleteClass(user.id, id);
  }

  // Without `from`/`to` deletes the ENTIRE imported timetable; with both only that
  // range. Starting from scratch is the main case (you imported the wrong
  // .ics), see the "Delete imported classes" button in ImportScheduleModal.
  @Delete()
  @ApiOperation({
    summary:
      'Deletes imported class occurrences (all of them, or only between from/to). Does not touch work shifts or notebook entries.',
  })
  @ApiQuery({ name: 'from', required: false, example: '2026-09-14' })
  @ApiQuery({ name: 'to', required: false, example: '2026-09-20' })
  deleteOccurrences(
    @CurrentUser() user: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    if (!from && !to) {
      return this.scheduleService.deleteOccurrences(user.id);
    }
    if (!isRealDateKey(from) || !isRealDateKey(to)) {
      throw new BadRequestException(
        'Send both "from" and "to" as YYYY-MM-DD, or neither to delete everything.',
      );
    }
    const fromDate = parseDateKey(from);
    const toDate = parseDateKey(to);
    if (fromDate.getTime() > toDate.getTime()) {
      throw new BadRequestException('"from" must not be after "to".');
    }
    return this.scheduleService.deleteOccurrences(user.id, {
      from: fromDate,
      to: toDate,
    });
  }

  // Rate limited separately (much tighter than the 100/min default):
  // each request hits the Google Distance Matrix API, which is paid above
  // a free quota. Nothing here should let a user exhaust
  // that quota alone by mistake (e.g. double click).
  @Post('commute/estimate')
  @Throttle(perMinute(SCHEDULE_COMMUTE_PER_MINUTE))
  @ApiOperation({
    summary:
      'Estimates driving time between two addresses via Google Maps and saves homeAddress/campusAddress/commuteMinutes on the user. Returns 503 if GOOGLE_MAPS_API_KEY is not configured on this server.',
  })
  estimateCommute(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: EstimateCommuteDto,
  ) {
    return this.scheduleService.estimateCommute(user.id, dto);
  }
}
