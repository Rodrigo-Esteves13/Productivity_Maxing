import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsInt,
  IsHexColor,
  Max,
  MaxLength,
} from 'class-validator';
import { TASK_TYPE_ORDER_MAX } from '../task-types.constants';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

// No "key" here on purpose: the admin only types the name, the technical key is
// generated automatically from it (see utils/generate-key.ts) and is never
// exposed for editing, see the comment in UpdateTaskTypeDto.
export class CreateTaskTypeDto {
  @ApiProperty({
    example: 'Academic',
    description:
      'Name shown in the interface. You can edit this whenever you want.',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  label: string;

  @ApiPropertyOptional({
    example: '#8b5cf6',
    description: 'Color in hexadecimal format',
  })
  @IsOptional()
  @IsHexColor()
  colorHex?: string;

  @ApiPropertyOptional({
    example: 1,
    description: 'Display order in the selects',
  })
  @IsOptional()
  @IsInt()
  @Max(TASK_TYPE_ORDER_MAX)
  order?: number;
}
