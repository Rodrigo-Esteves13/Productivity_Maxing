import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Patch,
  Delete,
  Query,
  UseGuards,
  Res,
  ParseUUIDPipe,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  RESULT_TRUNCATED_HEADER,
  type ListMeta,
} from '../common/pagination.util';
import { TasksService } from './tasks.service';
import { WeeklyReviewService } from './weekly-review.service';
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';
import { ConfirmOverdueDto } from './dto/confirm-overdue.dto';
import { BulkTaskIdsDto } from './dto/bulk-task-ids.dto';
import { BulkUpdateStatusDto } from './dto/bulk-update-status.dto';
import { BulkUpdateEffortDto } from './dto/bulk-update-effort.dto';
import { BulkRescheduleDto } from './dto/bulk-reschedule.dto';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ImportTasksDto } from './dto/import-tasks.dto';
import { ReorderTasksDto } from './dto/reorder-tasks.dto';
import { ListTasksQueryDto } from './dto/list-tasks-query.dto';

import { JwtOrApiKeyAuthGuard } from '../auth/guards/jwt-or-api-key-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-user.interface';
import { perMinute } from '../common/throttle.util';
import {
  TASK_IMPORT_PER_MINUTE,
  TASK_RESTORE_PER_MINUTE,
} from './tasks.constants';

@ApiTags('Task')
@ApiBearerAuth()
@UseGuards(JwtOrApiKeyAuthGuard)
@Controller('tasks')
export class TasksController {
  constructor(
    private readonly tasksService: TasksService,
    private readonly weeklyReviewService: WeeklyReviewService,
  ) {}

  // taskTypes and academicTaskTypes are no longer a fixed enum, they come from the DB and are
  // editable by admins at /admin/task-types and /admin/academic-task-types.
  @Get('meta')
  getMetadata() {
    return this.tasksService.getMeta();
  }

  // Literal route before ":id", otherwise "weekly-review" would be read as an id.
  @Get('weekly-review')
  weeklyReview(@CurrentUser() user: AuthenticatedUser) {
    return this.weeklyReviewService.build(user.id);
  }

  @Post()
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateTaskDto) {
    return this.tasksService.create(user.id, dto);
  }

  @Get()
  // periodId: omitted = active period of the user; 'all' = all periods
  // (aggregated view, "See all periods" in the selector); a UUID = that
  // specific period (ownership validated in the service).
  // limit/cursor/paginated optional: without cursor or paginated=true returns the
  // usual array (capped); with either of them, { items, nextCursor }.
  async findAll(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListTasksQueryDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const meta: ListMeta = {};
    const result = await this.tasksService.findAll(
      user.id,
      query.periodId,
      query,
      meta,
      query.tag,
    );
    if (meta.truncated) res.setHeader(RESULT_TRUNCATED_HEADER, 'true');
    return result;
  }

  @Get('today')
  findToday(@CurrentUser() user: AuthenticatedUser) {
    return this.tasksService.findToday(user.id);
  }

  // Overdue tasks still to be confirmed today, see "why" in the service.
  // Must come before @Get(':id') so the literal route is not swallowed
  // by the dynamic parameter.
  @Get('overdue-checkins')
  findPendingOverdueCheckins(@CurrentUser() user: AuthenticatedUser) {
    return this.tasksService.findPendingOverdueCheckins(user.id);
  }

  // Same reason as overdue-checkins above: literal routes have to come
  // before @Get/@Patch/@Delete(':id'), otherwise "bulk-status"/"bulk-delete"
  // would be interpreted as an :id.
  @Patch('bulk-status')
  bulkUpdateStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: BulkUpdateStatusDto,
  ) {
    return this.tasksService.bulkUpdateStatus(
      user.id,
      dto.ids,
      dto.progressStatus,
    );
  }

  // "Set effort" of multi-selection: literal, before @Patch(':id').
  @Patch('bulk-effort')
  bulkUpdateEffort(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: BulkUpdateEffortDto,
  ) {
    return this.tasksService.bulkUpdateEffort(user.id, dto.ids, dto.effort);
  }

  // "Move to today/tomorrow" of multi-selection on the Dashboard: literal,
  // so also before @Patch(':id').
  @Patch('bulk-reschedule')
  bulkReschedule(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: BulkRescheduleDto,
  ) {
    return this.tasksService.bulkReschedule(
      user.id,
      dto.ids,
      new Date(dto.date),
    );
  }

  // Drag-and-drop in TaskGrid (frontend). Same positioning reason as the
  // routes above, "reorder" can never be read as an :id.
  @Patch('reorder')
  reorder(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ReorderTasksDto,
  ) {
    return this.tasksService.reorder(user.id, dto.taskIds);
  }

  @Post('bulk-delete')
  bulkRemove(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: BulkTaskIdsDto,
  ) {
    return this.tasksService.bulkRemove(user.id, dto.ids);
  }

  // "Undo" of delete: restores soft-deleted tasks (same id).
  @Post('bulk-restore')
  @Throttle(perMinute(TASK_RESTORE_PER_MINUTE))
  bulkRestore(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: BulkTaskIdsDto,
  ) {
    return this.tasksService.bulkRestore(user.id, dto.ids);
  }

  // Excel/CSV import (SheetJS parses the file client-side, see
  // hooks/useTaskImport.ts on the frontend) - a bulk-create, so same
  // literal-path-before-:id reasoning as bulk-status/bulk-delete above.
  // Explicitly throttled tighter than the app default: up to 500 rows means
  // up to 500 sequential DB writes per request, more expensive than any
  // other endpoint in this controller.
  @Post('import')
  @Throttle(perMinute(TASK_IMPORT_PER_MINUTE))
  importTasks(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ImportTasksDto,
  ) {
    return this.tasksService.importTasks(user.id, dto);
  }

  @Get(':id/changes')
  listChanges(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.tasksService.listChanges(user.id, id);
  }

  @Get(':id')
  findOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.tasksService.findOne(user.id, id);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTaskDto,
  ) {
    return this.tasksService.update(user.id, id, dto);
  }

  @Patch(':id/overdue-checkin')
  confirmOverdue(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ConfirmOverdueDto,
  ) {
    return this.tasksService.confirmOverdue(user.id, id, dto);
  }

  @Delete(':id')
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.tasksService.remove(user.id, id);
  }
}
