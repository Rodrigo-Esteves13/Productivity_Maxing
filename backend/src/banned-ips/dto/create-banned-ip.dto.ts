import {
  IsString,
  IsNotEmpty,
  IsOptional,
  MaxLength,
  IsIP,
  IsIn,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BAN_DURATIONS, type BanDuration } from '../banned-ips.constants';

export class CreateBannedIpDto {
  // IsIP() without a version accepts IPv4 or IPv6: the req.ip of any request
  // can come in either of the two, depending on how the client reached
  // Render.
  @ApiProperty({ example: '203.0.113.42' })
  @IsString()
  @IsNotEmpty()
  @IsIP()
  ip: string;

  @ApiPropertyOptional({
    example: 'Repeated login attempts with random credentials',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @ApiPropertyOptional({
    enum: BAN_DURATIONS,
    description: 'How long the ban lasts. Omitted = PERMANENT.',
  })
  @IsOptional()
  @IsIn(BAN_DURATIONS)
  duration?: BanDuration;
}
