import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsInt,
  IsEnum,
  Min,
  Max,
  MaxLength,
  MinLength,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { CommuteMode } from '@prisma/client';
import { MUTABLE_PUSH_KEYS } from '../../push/push-messages';

// Used by PATCH /auth/me. It deliberately only has simple text/number fields: the
// avatar has its own endpoint (POST /auth/me/avatar) because it is a file upload,
// not a text field, so an arbitrary avatarUrl coming from the client is never
// accepted, only what Supabase Storage itself returns.
export class UpdateProfileDto {
  @ApiPropertyOptional({ example: 'Rodrigo Esteves' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name?: string;

  // Schedule/study plan (Phase 6) - see the full comment on User.commuteMinutes in
  // schema.prisma. homeAddress/campusAddress can also be saved directly here (manual
  // edit), although the normal path for all three together is
  // POST /schedule/commute/estimate.
  @ApiPropertyOptional({
    example: 25,
    description:
      'One-way commute time in minutes, used by the study plan generator.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(300)
  commuteMinutes?: number | null;

  // Not every student has a car - stored separately so that CommuteSettingsCard
  // remembers the choice even when the commute is edited by hand (without going
  // through the "Calculate automatically" button).
  @ApiPropertyOptional({ enum: CommuteMode, example: CommuteMode.TRANSIT })
  @IsOptional()
  @IsEnum(CommuteMode)
  commuteMode?: CommuteMode;

  @ApiPropertyOptional({ example: 'Rua Exemplo 123, Porto' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  homeAddress?: string | null;

  @ApiPropertyOptional({ example: 'Instituto XYZ, Maia' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  campusAddress?: string | null;

  // Minutes since midnight (Lisbon time). They only take effect when both are sent
  // together - see the comment on User.quietHoursStart/quietHoursEnd in
  // schema.prisma. In these five optional fields (commute, addresses, quiet hours),
  // `null` clears the stored value (@IsOptional lets null and undefined through).
  @ApiPropertyOptional({
    example: 1380,
    description:
      'Quiet hours start, minutes since midnight (e.g. 23:00 = 1380).',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1439)
  quietHoursStart?: number | null;

  @ApiPropertyOptional({
    example: 420,
    description: 'Quiet hours end, minutes since midnight (e.g. 07:00 = 420).',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1439)
  quietHoursEnd?: number | null;

  @ApiPropertyOptional({
    example: true,
    description: 'Email me 24h before the deadline of pending tasks.',
  })
  @IsOptional()
  @IsBoolean()
  deadlineEmailReminders?: boolean;

  @ApiPropertyOptional({
    example: true,
    description:
      'Push notification 24h before the deadline of pending tasks, on devices with notifications turned on.',
  })
  @IsOptional()
  @IsBoolean()
  deadlinePushReminders?: boolean;

  @ApiPropertyOptional({
    example: ['streakRisk'],
    enum: MUTABLE_PUSH_KEYS,
    description: 'Periodic push kinds the user turned off.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MUTABLE_PUSH_KEYS.length)
  @IsIn(MUTABLE_PUSH_KEYS, { each: true })
  mutedPushKinds?: string[];

  @ApiPropertyOptional({
    example: true,
    description:
      'When an academic task is completed, create light review tasks at +1/+3/+7 days.',
  })
  @IsOptional()
  @IsBoolean()
  spacedReviewsEnabled?: boolean;

  @ApiPropertyOptional({
    example: false,
    description:
      'New notebook entries start hidden from friends who can read your notes.',
  })
  @IsOptional()
  @IsBoolean()
  notesPrivateByDefault?: boolean;
}
