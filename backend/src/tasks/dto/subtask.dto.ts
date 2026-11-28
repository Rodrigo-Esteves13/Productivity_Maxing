import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export const MAX_SUBTASKS_PER_TASK = 100;
export const MAX_SUBTASK_TITLE_LENGTH = 200;

export class CreateSubtaskDto {
  @ApiProperty({ example: 'Resolver a ficha 3' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_SUBTASK_TITLE_LENGTH)
  title: string;
}

// Used when duplicating a task (copies the whole checklist at once).
export class CreateSubtasksBulkDto {
  @ApiProperty({ example: ['Ler capítulo 1', 'Fazer resumo'] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_SUBTASKS_PER_TASK)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(MAX_SUBTASK_TITLE_LENGTH, { each: true })
  titles: string[];
}

export class UpdateSubtaskDto {
  @ApiPropertyOptional({ example: 'Resolver a ficha 4' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_SUBTASK_TITLE_LENGTH)
  title?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isDone?: boolean;
}

export class ReorderSubtasksDto {
  @ApiProperty({
    description: 'All the subtask ids of the task, in the new order.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_SUBTASKS_PER_TASK)
  @IsUUID('all', { each: true })
  subtaskIds: string[];
}
