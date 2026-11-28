import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
  registerDecorator,
  type ValidationArguments,
  type ValidationOptions,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  APPROVAL_PRESET_KEYS,
  APPROVAL_ROUNDINGS,
  APPROVAL_SCALE_LIMIT,
  MAX_BELOW_SECOND_THRESHOLD_LIMIT,
} from '../presets';
import type { ApprovalPresetKey } from '../presets';
import type { ApprovalRounding, CustomRuleKind } from '../approval-rules.types';
import {
  CUSTOM_RULES_MAX,
  CUSTOM_RULE_KINDS,
  CUSTOM_RULE_LABEL_MAX,
  CUSTOM_RULE_MAX_BELOW_LIMIT,
} from '../custom-rules.constants';

const GRADE_DECIMALS = { maxDecimalPlaces: 2 };

/**
 * Optional but NOT nullable field: validation is skipped only when it is missing
 * (undefined). With @IsOptional() null would pass and cause a Prisma 500 on the
 * NOT NULL columns.
 */
const OptionalNotNull = () => ValidateIf((_, value) => value !== undefined);

interface ScaleFields {
  scaleMin?: number;
  scaleMax?: number;
}

// Compares only when both sides came in the body; the service validates again
// after merging with the preset/current rules.
function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** scaleMax must be greater than scaleMin (if both are present). */
function IsAboveScaleMin(options?: ValidationOptions) {
  return (object: object, propertyName: string) => {
    registerDecorator({
      name: 'isAboveScaleMin',
      target: object.constructor,
      propertyName,
      options: {
        message: 'scaleMax must be greater than scaleMin.',
        ...options,
      },
      validator: {
        validate(value: unknown, args: ValidationArguments) {
          const { scaleMin } = args.object as ScaleFields;
          if (!isFiniteNumber(value) || !isFiniteNumber(scaleMin)) return true;
          return value > scaleMin;
        },
      },
    });
  };
}

/** The value must stay within [scaleMin, scaleMax] (for whichever sides are present). */
function IsWithinScale(options?: ValidationOptions) {
  return (object: object, propertyName: string) => {
    registerDecorator({
      name: 'isWithinScale',
      target: object.constructor,
      propertyName,
      options: {
        message: `${propertyName} must be within the grade scale.`,
        ...options,
      },
      validator: {
        validate(value: unknown, args: ValidationArguments) {
          if (!isFiniteNumber(value)) return true;
          const { scaleMin, scaleMax } = args.object as ScaleFields;
          if (isFiniteNumber(scaleMin) && value < scaleMin) return false;
          if (isFiniteNumber(scaleMax) && value > scaleMax) return false;
          return true;
        },
      },
    });
  };
}

const KIND_MAX_BELOW: CustomRuleKind = 'MAX_BELOW';

/** Empty (or whitespace-only) text becomes null; the rest is returned trimmed. */
const trimToNull = ({ value }: { value: unknown }): unknown => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};

/** One extra rule. maxBelow only exists (and is required) in MAX_BELOW. */
export class CustomRuleDto {
  @ApiPropertyOptional({ enum: CUSTOM_RULE_KINDS })
  @IsIn(CUSTOM_RULE_KINDS)
  kind!: CustomRuleKind;

  @ApiPropertyOptional({ example: 8 })
  @IsNumber(GRADE_DECIMALS)
  @Min(0)
  @Max(APPROVAL_SCALE_LIMIT)
  threshold!: number;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Required for MAX_BELOW, must be null for GROUP_AVG_MIN.',
  })
  @ValidateIf(
    (o: CustomRuleDto) => o.kind === KIND_MAX_BELOW || o.maxBelow != null,
  )
  @IsInt()
  @Min(0)
  @Max(CUSTOM_RULE_MAX_BELOW_LIMIT)
  @IsNullForGroupAvg()
  maxBelow?: number | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Only components whose name contains this text. null = all.',
  })
  @Transform(trimToNull)
  @IsOptional()
  @IsString()
  @MaxLength(CUSTOM_RULE_LABEL_MAX)
  labelContains?: string | null;
}

/** maxBelow only makes sense in MAX_BELOW. */
function IsNullForGroupAvg(options?: ValidationOptions) {
  return (object: object, propertyName: string) => {
    registerDecorator({
      name: 'isNullForGroupAvg',
      target: object.constructor,
      propertyName,
      options: {
        message: 'maxBelow is only allowed for MAX_BELOW rules.',
        ...options,
      },
      validator: {
        validate(value: unknown, args: ValidationArguments) {
          const { kind } = args.object as CustomRuleDto;
          return kind === KIND_MAX_BELOW || value == null;
        },
      },
    });
  };
}

/**
 * PUT of the rules of a program or course. Everything is optional: what is
 * missing comes from the chosen preset (presetKey) or, without a preset, from
 * the already saved rules and finally from the generic preset. null turns off
 * only the optional rules (presetKey, componentMinGrade, secondThreshold,
 * maxBelowSecondThreshold); in the other fields null is rejected.
 */
export class UpsertApprovalRulesDto {
  @ApiPropertyOptional({ enum: APPROVAL_PRESET_KEYS, nullable: true })
  @IsOptional()
  @IsIn(APPROVAL_PRESET_KEYS)
  presetKey?: ApprovalPresetKey | null;

  @ApiPropertyOptional({ example: 0 })
  @OptionalNotNull()
  @IsNumber(GRADE_DECIMALS)
  @Min(0)
  @Max(APPROVAL_SCALE_LIMIT)
  scaleMin?: number;

  @ApiPropertyOptional({ example: 20 })
  @OptionalNotNull()
  @IsNumber(GRADE_DECIMALS)
  @Min(0)
  @Max(APPROVAL_SCALE_LIMIT)
  @IsAboveScaleMin()
  scaleMax?: number;

  @ApiPropertyOptional({
    example: 10,
    description: 'Final grade (after rounding) needed to pass.',
  })
  @OptionalNotNull()
  @IsNumber(GRADE_DECIMALS)
  @IsWithinScale()
  passMark?: number;

  @ApiPropertyOptional({ enum: APPROVAL_ROUNDINGS })
  @OptionalNotNull()
  @IsIn(APPROVAL_ROUNDINGS)
  rounding?: ApprovalRounding;

  @ApiPropertyOptional({
    nullable: true,
    description: 'No assessed component may be below this. null disables it.',
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsNumber(GRADE_DECIMALS)
  @IsWithinScale()
  componentMinGrade?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsNumber(GRADE_DECIMALS)
  @IsWithinScale()
  secondThreshold?: number | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Max components below secondThreshold.',
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(0)
  @Max(MAX_BELOW_SECOND_THRESHOLD_LIMIT)
  maxBelowSecondThreshold?: number | null;

  @ApiPropertyOptional()
  @OptionalNotNull()
  @IsBoolean()
  hasExamTrack?: boolean;

  @ApiPropertyOptional()
  @OptionalNotNull()
  @IsBoolean()
  hasResitTrack?: boolean;

  @ApiPropertyOptional({
    type: [CustomRuleDto],
    description: 'Extra rules on top of the fixed ones. [] clears them.',
  })
  @OptionalNotNull()
  @IsArray()
  @ArrayMaxSize(CUSTOM_RULES_MAX)
  @ValidateNested({ each: true })
  @Type(() => CustomRuleDto)
  customRules?: CustomRuleDto[];
}
