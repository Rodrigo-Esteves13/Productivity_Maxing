import { PartialType, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';
import { CreateAcademicTaskTypeDto } from './create-academic-task-type.dto';

// Same as UpdateTaskTypeDto: no key to omit, PartialType is enough.
// taskTypeId stays optional here: it allows "moving" the subcategory to
// another parent TaskType, if you ever need that in the UI.
export class UpdateAcademicTaskTypeDto extends PartialType(
  CreateAcademicTaskTypeDto,
) {
  @ApiPropertyOptional({
    example: false,
    description: 'Deactivates without deleting (soft delete)',
  })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
