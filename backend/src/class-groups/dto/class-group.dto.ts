import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  IsNumber,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { NormalizeEmail } from '../../auth/email.util';
import { EMAIL_MAX_LENGTH } from '../../auth/dto/auth-limits';
import {
  ANNOUNCEMENT_BODY_MAX_LENGTH,
  ANNOUNCEMENT_TITLE_MAX_LENGTH,
  INVITE_CODE_PATTERN,
  SEARCH_QUERY_MAX_LENGTH,
  CLASS_GROUP_DESCRIPTION_MAX_LENGTH,
  CLASS_GROUP_NAME_MAX_LENGTH,
  CLASS_GROUP_NOTE_MAX_CONTENT_LENGTH,
  CLASS_GROUP_NOTE_TITLE_MAX_LENGTH,
} from '../class-groups.constants';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const upperTrim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

export class CreateClassGroupDto {
  @ApiProperty({ example: 'LEI 2A Class 3' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(CLASS_GROUP_NAME_MAX_LENGTH)
  name: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(CLASS_GROUP_DESCRIPTION_MAX_LENGTH)
  description?: string;
}

export class UpdateClassGroupDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(CLASS_GROUP_NAME_MAX_LENGTH)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(CLASS_GROUP_DESCRIPTION_MAX_LENGTH)
  description?: string;

  @ApiPropertyOptional({
    description:
      'When false, only the class representative creates and edits class notes.',
  })
  @IsOptional()
  @IsBoolean()
  membersCanEditNotes?: boolean;
}

export class JoinClassGroupDto {
  @ApiProperty({ example: 'K7PQ2MXA' })
  @Transform(upperTrim)
  @IsString()
  @Matches(INVITE_CODE_PATTERN)
  code: string;
}

// Direct invite: a friend by id; an admin can use the email of any account.
export class InviteToClassGroupDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  userId?: string;

  @ApiPropertyOptional({ example: 'colega@example.com' })
  @IsOptional()
  @NormalizeEmail()
  @IsEmail()
  @MaxLength(EMAIL_MAX_LENGTH)
  email?: string;
}

export class TransferRepresentativeDto {
  @ApiProperty({
    description: 'Member who becomes the new class representative.',
  })
  @IsUUID()
  userId: string;
}

export class CreateAnnouncementDto {
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(ANNOUNCEMENT_TITLE_MAX_LENGTH)
  title: string;

  @ApiProperty()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(ANNOUNCEMENT_BODY_MAX_LENGTH)
  body: string;
}

export class CreateClassGroupNoteDto {
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(CLASS_GROUP_NOTE_TITLE_MAX_LENGTH)
  title: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(CLASS_GROUP_NOTE_MAX_CONTENT_LENGTH)
  content?: string;
}

export class SaveClassGroupNoteDto {
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(CLASS_GROUP_NOTE_TITLE_MAX_LENGTH)
  title: string;

  @ApiProperty()
  @IsString()
  @MaxLength(CLASS_GROUP_NOTE_MAX_CONTENT_LENGTH)
  content: string;

  @ApiProperty({
    description:
      'Version the client last loaded. A different current version returns 409 with the latest note.',
  })
  @IsInt()
  @Min(1)
  baseVersion: number;
}

export class ShareProgramDto {
  @ApiProperty({ description: 'One of your programs (Grades).' })
  @IsUUID()
  programId: string;
}

export class ShareClassGroupScheduleDto {
  @ApiProperty({ description: 'Share your class timetable with this class.' })
  @IsBoolean()
  share: boolean;
}

export class CopyClassGroupSubjectDto {
  @ApiProperty({ example: 'Computacao Movel' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  subject: string;
}

export class LinkAreaDto {
  @ApiProperty({ description: 'One of your notebook subjects (areas).' })
  @IsUUID()
  areaId: string;
}

export class SharePackDto {
  @ApiProperty({ description: 'One of YOUR task packs.' })
  @IsUUID()
  packId: string;
}

export class SearchClassGroupNotesQueryDto {
  @ApiProperty({ example: 'resumo' })
  @Transform(trim)
  @IsString()
  @MaxLength(SEARCH_QUERY_MAX_LENGTH)
  q: string;
}

// Class group deadlines: only the academic types with a date (no side task).
export const CLASS_GROUP_DEADLINE_KINDS = [
  'FREQUENCIA',
  'TRABALHO_PRATICO',
] as const;

export class CreateClassGroupDeadlineDto {
  @ApiProperty({ example: 'Midterm' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title: string;

  @ApiProperty({ example: 'Computer Networks' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  subject: string;

  @ApiProperty({ example: '2026-11-12T09:00:00.000Z' })
  @IsDateString()
  dueAt: string;

  @ApiPropertyOptional({
    example: 40,
    description: 'Weight in the final grade (%).',
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  weightPercentage?: number | null;

  @ApiProperty({ enum: CLASS_GROUP_DEADLINE_KINDS })
  @IsIn(CLASS_GROUP_DEADLINE_KINDS)
  kind: string;
}

export class UpdateClassGroupDeadlineDto extends PartialType(
  CreateClassGroupDeadlineDto,
) {}

export class AdoptClassGroupDeadlineDto {
  @ApiProperty({ description: 'Your subject (area) the task goes into.' })
  @IsUUID()
  areaId: string;
}
