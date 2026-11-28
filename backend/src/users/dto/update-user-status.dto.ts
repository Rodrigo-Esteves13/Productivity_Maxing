import { IsString, IsNotEmpty, IsDateString, MaxLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

// The reason is always mandatory (unlike BannedIp, where reason is
// optional): suspending/banning an ACCOUNT (not an anonymous IP) is a far
// more serious action, it is always recorded with a justification.
export class SuspendUserDto {
  @ApiProperty({ example: 'Spam in shared notes - 3 reports.' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason: string;

  @ApiProperty({ example: '2026-10-01T00:00:00.000Z' })
  @IsDateString()
  until: string;
}

export class BanUserDto {
  @ApiProperty({
    example: 'Account used to distribute malware in Notebook attachments.',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason: string;
}
