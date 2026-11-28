import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsDefined,
  IsIn,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  NotContains,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  TEMPLATE_CHECKLIST_MAX_LENGTH,
  TEMPLATE_KEY_MAX_LENGTH,
  TEMPLATE_LINK_MAX_LENGTH,
  TEMPLATE_NAME_MAX_LENGTH,
  TEMPLATE_NUMBER_MAX_LENGTH,
  TEMPLATE_RECURRENCE_FREQUENCIES,
  TEMPLATE_TEXT_MAX_LENGTH,
  TEMPLATE_TITLE_MAX_LENGTH,
} from '../task-templates.constants';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// PostgreSQL cannot store the NUL character (text or jsonb).
const NUL = '\u0000';

const BoundedText = (maxLength: number) =>
  applyDecorators(IsString(), MaxLength(maxLength), NotContains(NUL));

// A form field the template may leave out. null is rejected.
const OptionalField = (maxLength: number) =>
  applyDecorators(
    ValidateIf((_, value) => value !== undefined),
    BoundedText(maxLength),
  );

const TemplateName = () =>
  applyDecorators(
    Transform(trim),
    IsNotEmpty(),
    BoundedText(TEMPLATE_NAME_MAX_LENGTH),
  );

// Closed list: same keys as TEMPLATE_FIELDS in the frontend.
export class TaskTemplateFieldsDto {
  @OptionalField(TEMPLATE_TITLE_MAX_LENGTH)
  title?: string;

  @OptionalField(TEMPLATE_KEY_MAX_LENGTH)
  type?: string;

  @OptionalField(TEMPLATE_KEY_MAX_LENGTH)
  academicType?: string;

  @OptionalField(TEMPLATE_KEY_MAX_LENGTH)
  difficulty?: string;

  @OptionalField(TEMPLATE_KEY_MAX_LENGTH)
  effort?: string;

  @OptionalField(TEMPLATE_KEY_MAX_LENGTH)
  priority?: string;

  @OptionalField(TEMPLATE_KEY_MAX_LENGTH)
  areaId?: string;

  @OptionalField(TEMPLATE_TEXT_MAX_LENGTH)
  topics?: string;

  @OptionalField(TEMPLATE_LINK_MAX_LENGTH)
  referenceLink?: string;

  @OptionalField(TEMPLATE_TEXT_MAX_LENGTH)
  notes?: string;

  @OptionalField(TEMPLATE_NUMBER_MAX_LENGTH)
  targetGrade?: string;

  @OptionalField(TEMPLATE_NUMBER_MAX_LENGTH)
  weightPercentage?: string;

  @OptionalField(TEMPLATE_NUMBER_MAX_LENGTH)
  estimatedMinutes?: string;
}

export class TaskTemplateRecurrenceDto {
  @ApiProperty({ enum: TEMPLATE_RECURRENCE_FREQUENCIES })
  @IsIn(TEMPLATE_RECURRENCE_FREQUENCIES)
  frequency: (typeof TEMPLATE_RECURRENCE_FREQUENCIES)[number];

  @ApiProperty({ example: '1' })
  @BoundedText(TEMPLATE_NUMBER_MAX_LENGTH)
  interval: string;
}

export class TaskTemplateDataDto {
  @ApiProperty({ type: TaskTemplateFieldsDto })
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => TaskTemplateFieldsDto)
  fields: TaskTemplateFieldsDto;

  @ApiProperty({ example: 'Read the guide\nSubmit' })
  @BoundedText(TEMPLATE_CHECKLIST_MAX_LENGTH)
  checklist: string;

  @ApiProperty({ type: TaskTemplateRecurrenceDto })
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => TaskTemplateRecurrenceDto)
  recurrence: TaskTemplateRecurrenceDto;
}

export class SaveTaskTemplateDto {
  @ApiProperty({ example: 'Weekly lab report' })
  @TemplateName()
  name: string;

  @ApiProperty({ type: TaskTemplateDataDto })
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => TaskTemplateDataDto)
  data: TaskTemplateDataDto;

  @ApiPropertyOptional({
    description:
      'Replace the template that already has this name (case-insensitive). Without it, a taken name is a 409.',
  })
  @IsOptional()
  @IsBoolean()
  overwrite?: boolean;
}

export class RenameTaskTemplateDto {
  @ApiProperty({ example: 'Lab report' })
  @TemplateName()
  name: string;
}
