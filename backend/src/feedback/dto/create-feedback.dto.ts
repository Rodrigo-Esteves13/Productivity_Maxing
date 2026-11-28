import { FeedbackCategory } from '@prisma/client';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { FEEDBACK_USER_REPLY_MAX_LENGTH } from '../feedback.constants';

const FEEDBACK_MESSAGE_MIN_LENGTH = 3;
// The minimum counts without leading/trailing spaces: "   " never passes.
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const FEEDBACK_MESSAGE_MAX_LENGTH = 2000;

// The author can only change the text.
export class UpdateOwnFeedbackDto {
  @Transform(trim)
  @IsString()
  @MinLength(FEEDBACK_MESSAGE_MIN_LENGTH)
  @MaxLength(FEEDBACK_MESSAGE_MAX_LENGTH)
  message: string;
}

// The author's answer to the admin reply. Short answers ("ok") are fine.
export class UserReplyFeedbackDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(FEEDBACK_USER_REPLY_MAX_LENGTH)
  message: string;
}

export class CreateFeedbackDto {
  @IsEnum(FeedbackCategory)
  category: FeedbackCategory;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  rating?: number;

  // Any language (includes CJK): only the size is limited, never the alphabet.
  @Transform(trim)
  @IsString()
  @MinLength(FEEDBACK_MESSAGE_MIN_LENGTH)
  @MaxLength(FEEDBACK_MESSAGE_MAX_LENGTH)
  message: string;

  // App language (short code: en, pt, zh...).
  @IsOptional()
  @IsString()
  @MaxLength(10)
  language?: string;

  // Route they were on (e.g. /tasks): helps understand the context.
  @IsOptional()
  @IsString()
  @MaxLength(200)
  page?: string;
}
