import {
  IsArray,
  ArrayMinSize,
  ArrayMaxSize,
  IsString,
  IsUUID,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

// The full order in which the tasks should now appear: the index of
// each ID in this list becomes its new sortOrder (see TasksService.reorder).
export class ReorderTasksDto {
  @ApiProperty({ type: [String], example: ['uuid-1', 'uuid-2', 'uuid-3'] })
  @IsArray()
  @ArrayMinSize(1)
  // A drag never involves more tasks than those visible in the grid at
  // once. This limit is only a safety net against an absurd
  // payload, not a real usage expectation.
  @ArrayMaxSize(2000)
  @IsString({ each: true })
  @IsUUID('all', { each: true })
  taskIds: string[];
}
