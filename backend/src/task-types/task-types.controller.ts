import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Patch,
  Delete,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { TaskTypesService } from './task-types.service';
import { CreateTaskTypeDto } from './dto/create-task-type.dto';
import { UpdateTaskTypeDto } from './dto/update-task-type.dto';
import { CreateAcademicTaskTypeDto } from './dto/create-academic-task-type.dto';
import { UpdateAcademicTaskTypeDto } from './dto/update-academic-task-type.dto';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';

// Note: the listing "for normal use" (active only) is already served by GET /tasks/meta.
// This controller only serves the ADMIN for management (see all incl. inactive, create, edit, deactivate).
@ApiTags('TaskTypes (Admin)')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
@ApiBearerAuth()
@Controller()
export class TaskTypesController {
  constructor(private readonly taskTypesService: TaskTypesService) {}

  // TaskType

  @Get('admin/task-types')
  @ApiOperation({
    summary: 'Lists all task types, including inactive ones (Admin only)',
  })
  findAllTaskTypes() {
    return this.taskTypesService.findAllTaskTypes(false);
  }

  @Post('admin/task-types')
  @ApiOperation({ summary: 'Creates a new task type (Admin only)' })
  createTaskType(@Body() dto: CreateTaskTypeDto) {
    return this.taskTypesService.createTaskType(dto);
  }

  @Patch('admin/task-types/:id')
  @ApiOperation({
    summary:
      'Edits label/color/order/active status of a task type (Admin only)',
  })
  updateTaskType(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTaskTypeDto,
  ) {
    return this.taskTypesService.updateTaskType(id, dto);
  }

  @Delete('admin/task-types/:id')
  @ApiOperation({
    summary: 'Deactivates a task type, without deleting it (Admin only)',
  })
  removeTaskType(@Param('id', ParseUUIDPipe) id: string) {
    return this.taskTypesService.removeTaskType(id);
  }

  // AcademicTaskType

  @Get('admin/academic-task-types')
  @ApiOperation({
    summary:
      'Lists all academic subcategories, including inactive ones (Admin only)',
  })
  findAllAcademicTaskTypes() {
    return this.taskTypesService.findAllAcademicTaskTypes(false);
  }

  @Post('admin/academic-task-types')
  @ApiOperation({
    summary: 'Creates a new academic subcategory (Admin only)',
  })
  createAcademicTaskType(@Body() dto: CreateAcademicTaskTypeDto) {
    return this.taskTypesService.createAcademicTaskType(dto);
  }

  @Patch('admin/academic-task-types/:id')
  @ApiOperation({ summary: 'Edits an academic subcategory (Admin only)' })
  updateAcademicTaskType(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAcademicTaskTypeDto,
  ) {
    return this.taskTypesService.updateAcademicTaskType(id, dto);
  }

  @Delete('admin/academic-task-types/:id')
  @ApiOperation({
    summary:
      'Deactivates an academic subcategory, without deleting it (Admin only)',
  })
  removeAcademicTaskType(@Param('id', ParseUUIDPipe) id: string) {
    return this.taskTypesService.removeAcademicTaskType(id);
  }
}
