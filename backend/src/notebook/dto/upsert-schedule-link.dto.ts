import { IsString, IsNotEmpty, IsUUID, MaxLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class UpsertScheduleLinkDto {
  @ApiProperty({ example: 'a1b2c3d4-...' })
  @IsUUID()
  areaId: string;

  // Exact text as it appears in ClassOccurrence.subject (coming from the
  // .ics), normally the short faculty acronym (e.g. "PC"), not the full
  // course name. See ImportScheduleRowDto.subject.
  @ApiProperty({ example: 'PC' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  scheduleSubject: string;
}
