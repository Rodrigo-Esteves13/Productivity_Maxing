import {
  IsString,
  IsNotEmpty,
  IsDateString,
  IsOptional,
  IsInt,
  Min,
  Max,
  MaxLength,
  IsArray,
  ArrayMinSize,
  ArrayMaxSize,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/**
 * One class occurrence, already parsed from the .ics in the frontend (see
 * utils/parseIcsSchedule.ts). The backend never reads .ics files
 * directly, it only receives already structured rows. Same pattern as the task
 * import (ImportTaskRowDto): parsing stays on the client, the backend only
 * validates and saves.
 */
export class ImportScheduleRowDto {
  @ApiProperty({
    example: '2026-09-14T00:00:00.000Z',
    description:
      'Class date (day only matters here - the exact time lives in startMinutes/endMinutes below).',
  })
  @IsDateString()
  date: string;

  @ApiProperty({
    example: 1035,
    description: 'Start time, minutes since midnight, Lisbon local time.',
  })
  @IsInt()
  @Min(0)
  @Max(1439)
  startMinutes: number;

  @ApiProperty({
    example: 1215,
    description: 'End time, minutes since midnight, Lisbon local time.',
  })
  @IsInt()
  @Min(1)
  @Max(1440)
  endMinutes: number;

  @ApiProperty({ example: 'Mobile Computing' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  subject: string;

  @ApiPropertyOptional({ example: 'A.Lab.1' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  location?: string;

  @ApiPropertyOptional({ example: 'Alexandre Valente Conceicao Pereira Sousa' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  professor?: string;

  @ApiProperty({
    example: '1212_1C4586_5_3_202609140615_202609140915',
    description:
      'The .ics VEVENT UID. Used as the upsert key ([userId, externalUid] unique constraint) so re-importing the same file, or a new export whose window overlaps the last one, never duplicates a row.',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  externalUid: string;
}

export class ImportScheduleDto {
  @ApiProperty({ type: [ImportScheduleRowDto] })
  @IsArray()
  @ArrayMinSize(1)
  // A whole semester of classes (5-6 courses x ~15 weeks x 1-2 blocks)
  // fits comfortably here, same bounding logic that ImportTasksDto uses
  // against a disproportionate payload.
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => ImportScheduleRowDto)
  occurrences: ImportScheduleRowDto[];
}
