import { IsString, IsNotEmpty, IsEnum, MaxLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { CommuteMode } from '@prisma/client';

// Both required: this endpoint immediately saves homeAddress/campusAddress +
// the resulting commuteMinutes on the User (see ScheduleService.estimateCommute).
// It is not just a "preview", it is the automatic setup flow itself.
// To edit only the manual value without addresses, the path is still
// PATCH /auth/me { commuteMinutes }.
export class EstimateCommuteDto {
  @ApiProperty({ example: 'Rua Exemplo 123, Porto' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  homeAddress: string;

  @ApiProperty({ example: 'Instituto XYZ, Maia' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  campusAddress: string;

  // Not every student has a car: mode selects which kind of route the
  // Distance Matrix API computes (the enum values match the ones
  // accepted by the API itself). Required because there is no "right default
  // mode" that fits everyone. The frontend always has a
  // dropdown selected, it is never left unchosen.
  @ApiProperty({ enum: CommuteMode, example: CommuteMode.TRANSIT })
  @IsEnum(CommuteMode)
  mode: CommuteMode;
}
