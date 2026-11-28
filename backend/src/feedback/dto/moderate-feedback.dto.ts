import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export const FEEDBACK_REPLY_MAX_LENGTH = 2000;

export class ResolveFeedbackDto {
  @ApiProperty()
  @IsBoolean()
  isResolved: boolean;
}

// Admin reply to the author. `resolve` closes the feedback in the same action.
export class ReplyFeedbackDto {
  @ApiProperty({ example: 'Thanks, this is now on the roadmap.' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(FEEDBACK_REPLY_MAX_LENGTH)
  message: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  resolve?: boolean;
}

// Reject: closes as REJECTED, with an optional reason the author sees.
export class RejectFeedbackDto {
  @ApiPropertyOptional({ example: 'Out of scope for the app.' })
  @IsOptional()
  @IsString()
  @MaxLength(FEEDBACK_REPLY_MAX_LENGTH)
  reason?: string;
}

export class MuteFeedbackDto {
  @ApiProperty()
  @IsBoolean()
  muted: boolean;
}
