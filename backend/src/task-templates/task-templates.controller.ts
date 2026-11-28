import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-user.interface';
import { perMinute } from '../common/throttle.util';
import {
  RenameTaskTemplateDto,
  SaveTaskTemplateDto,
} from './dto/task-template.dto';
import { TASK_TEMPLATE_WRITES_PER_MINUTE } from './task-templates.constants';
import { TaskTemplatesService } from './task-templates.service';

// CSRF is checked by the global CsrfGuard.
@ApiTags('Task templates')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('task-templates')
export class TaskTemplatesController {
  constructor(private readonly templates: TaskTemplatesService) {}

  @Get()
  @ApiOperation({ summary: 'Your task templates.' })
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.templates.list(user.id);
  }

  @Post()
  @Throttle(perMinute(TASK_TEMPLATE_WRITES_PER_MINUTE))
  @ApiOperation({
    summary: 'Creates a template, or replaces one with overwrite=true.',
  })
  save(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: SaveTaskTemplateDto,
  ) {
    return this.templates.save(user.id, dto);
  }

  @Patch(':id')
  @Throttle(perMinute(TASK_TEMPLATE_WRITES_PER_MINUTE))
  @ApiOperation({ summary: 'Renames a template.' })
  rename(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RenameTaskTemplateDto,
  ) {
    return this.templates.rename(user.id, id, dto.name);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle(perMinute(TASK_TEMPLATE_WRITES_PER_MINUTE))
  @ApiOperation({ summary: 'Deletes a template.' })
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.templates.remove(user.id, id);
  }
}
