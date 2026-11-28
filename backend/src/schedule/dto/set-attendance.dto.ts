import { IsBoolean, ValidateIf } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

// PATCH /schedule/:id/attendance. null clears the mark (back to "unmarked");
// the field must always be sent. Without it IsBoolean fails, so an empty
// body never deletes an attendance by accident.
export class SetAttendanceDto {
  @ApiProperty({
    type: Boolean,
    nullable: true,
    example: true,
    description: 'true = attended, false = missed, null = not marked.',
  })
  @ValidateIf((dto: SetAttendanceDto) => dto.attended !== null)
  @IsBoolean()
  attended!: boolean | null;
}

export class SetClassCancelledDto {
  @ApiProperty({
    example: true,
    description: 'true = the class did not happen (teacher absent).',
  })
  @IsBoolean()
  cancelled!: boolean;
}
