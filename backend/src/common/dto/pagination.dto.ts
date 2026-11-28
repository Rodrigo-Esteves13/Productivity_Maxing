import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

// Common base for any listing paginated by skip/take (see
// QuerySecurityLogsDto and QueryAppealsDto). Extracted when the second
// consumer appeared: with a single use the abstraction was not worth it.
export class PaginationDto {
  @ApiPropertyOptional({
    example: 0,
    description: 'How many records to skip (for pagination)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  skip?: number = 0;

  @ApiPropertyOptional({
    example: 25,
    description: 'How many records to return (max 100)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  take?: number = 25;
}
