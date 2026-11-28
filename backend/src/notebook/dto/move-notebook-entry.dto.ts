import { IsUUID } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class MoveNotebookEntryDto {
  @ApiProperty({
    example: 'a1b2c3d4-...',
    description: 'Course (official or your own) the entry moves to.',
  })
  @IsUUID()
  areaId: string;
}
