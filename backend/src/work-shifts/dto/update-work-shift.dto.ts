import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { CommuteMode } from '@prisma/client';
import { DATE_KEY_PATTERN } from '../../common/date-key.util';
import {
  MAX_ADDRESS_LENGTH,
  MAX_BUFFER_MINUTES,
  MAX_LABEL_LENGTH,
} from '../work-shifts.constants';

// All optional: only the fields sent change. Sending dayOfWeek OR date
// switches the recurrence (the other becomes null); sending both is a 400.
export class UpdateWorkShiftDto {
  @ApiPropertyOptional({ example: 2 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(6)
  dayOfWeek?: number;

  @ApiPropertyOptional({ example: '2026-10-09' })
  @IsOptional()
  @Matches(DATE_KEY_PATTERN, { message: 'date must be formatted YYYY-MM-DD.' })
  date?: string;

  // null clears it (the weekly shift then counts since forever).
  @ApiPropertyOptional({ example: '2026-11-02', nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Matches(DATE_KEY_PATTERN, {
    message: 'startsOn must be formatted YYYY-MM-DD.',
  })
  startsOn?: string | null;

  @ApiPropertyOptional({ example: 540 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1439)
  startMinutes?: number;

  @ApiPropertyOptional({ example: 1020 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1440)
  endMinutes?: number;

  @ApiPropertyOptional({ example: 20 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_BUFFER_MINUTES)
  bufferMinutes?: number;

  @ApiPropertyOptional({ example: 'Opening shift' })
  @IsOptional()
  @IsString()
  @MaxLength(MAX_LABEL_LENGTH)
  label?: string;

  // null detaches the shift from the location (goes back to using label/bufferMinutes).
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  commitmentId?: string | null;

  // One-off event: address and means of transport for the day itinerary
  // (shifts of a location use the location's address).
  // Empty clears the address.
  @ApiPropertyOptional({ example: 'Rua Exemplo 5, Porto' })
  @IsOptional()
  @IsString()
  @MaxLength(MAX_ADDRESS_LENGTH)
  address?: string;

  @ApiPropertyOptional({ enum: CommuteMode })
  @IsOptional()
  @IsEnum(CommuteMode)
  commuteMode?: CommuteMode;
}
