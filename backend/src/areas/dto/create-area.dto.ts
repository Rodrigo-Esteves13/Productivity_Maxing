import {
  IsHexColor,
  IsString,
  IsNotEmpty,
  IsOptional,
  IsInt,
  Min,
  Max,
  MaxLength,
} from 'class-validator';
import { MAX_AREA_CREDITS } from '../areas.constants';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateAreaDto {
  @ApiProperty({ example: 'Mathematics', description: 'Area name' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @ApiProperty({
    example: '#FF5733',
    description: 'Color in hexadecimal format',
  })
  @IsOptional()
  @IsHexColor()
  colorHex: string;

  @ApiPropertyOptional({
    example: 'ACADEMICO',
    description:
      'TaskType key used by default in this Area (e.g. "CDR" -> "ACADEMICO"). null/omitted = no associated type (e.g. hobbies).',
    nullable: true,
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  defaultTaskType?: string | null;

  @ApiPropertyOptional({
    example: 6,
    description:
      'Credits (ECTS or equivalent) of this course. Optional - not every education level uses this concept (e.g. secondary school). null/omitted = no credits defined, enters the average calculation with weight 1.',
    nullable: true,
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_AREA_CREDITS)
  credits?: number | null;
}
