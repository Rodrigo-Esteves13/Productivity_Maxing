import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsInt,
  IsHexColor,
  Max,
  MaxLength,
} from 'class-validator';
import { PRIORITY_ORDER_MAX } from '../priorities.constants';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

// No "key" here on purpose, same reason as CreateTaskTypeDto: the admin
// only writes the name, the technical key is generated automatically from it
// (see utils/generate-key.ts, reused from task-types/utils) and is never
// exposed for editing.
export class CreatePriorityDto {
  @ApiProperty({
    example: 'Urgent',
    description:
      'Name shown in the interface. You can edit this whenever you want.',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  label: string;

  @ApiPropertyOptional({
    example: '#ef4444',
    description: 'Color in hexadecimal format',
  })
  @IsOptional()
  @IsHexColor()
  colorHex?: string;

  @ApiPropertyOptional({
    example: 3,
    description: 'Display order in the selects',
  })
  @IsOptional()
  @IsInt()
  @Max(PRIORITY_ORDER_MAX)
  order?: number;
}
