import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsInt,
  IsBoolean,
  IsUUID,
  Max,
  MaxLength,
} from 'class-validator';
import { TASK_TYPE_ORDER_MAX } from '../task-types.constants';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

// No "key" here for the same reason as in CreateTaskTypeDto: it is generated
// automatically from the label. taskTypeId (not taskTypeKey) because the
// admin picks the parent TaskType from a list already loaded in the UI,
// which already has the id at hand. No point forcing it through the key.
export class CreateAcademicTaskTypeDto {
  @ApiProperty({
    example: 'Practical Assignment',
    description:
      'Name shown in the interface. You can edit this whenever you want.',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  label: string;

  @ApiProperty({
    description: 'ID of the parent TaskType this subcategory belongs to',
  })
  @IsUUID()
  taskTypeId: string;

  @ApiPropertyOptional({
    example: 1,
    description: 'Display order in the select',
  })
  @IsOptional()
  @IsInt()
  @Max(TASK_TYPE_ORDER_MAX)
  order?: number;

  @ApiPropertyOptional({
    example: true,
    description:
      'Fixed-date event (test, exam, presentation). Finishing it after the day never counts as late.',
  })
  @IsOptional()
  @IsBoolean()
  isEvent?: boolean;
}
