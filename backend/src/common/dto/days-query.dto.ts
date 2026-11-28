import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

// Shared `?days=N` query (window in days, today included). Before, each
// controller did its own Number()/clamp by hand, with different defaults, and
// silently accepted junk such as `days=1e9` or `days=abc`.
export const DAYS_QUERY_MIN = 1;
export const DAYS_QUERY_MAX = 365;
export const DAYS_QUERY_DEFAULT = 30;

export interface DaysQueryOptions {
  defaultDays: number;
  maxDays: number;
  minDays?: number;
}

/**
 * Query class with per route limits. Usage:
 *   export class HistoryQueryDto extends createDaysQueryDto({ defaultDays: 14, maxDays: 90 }) {}
 * Out of limits (or not an integer) responds 400; without `days` uses the default.
 */
export function createDaysQueryDto({
  defaultDays,
  maxDays,
  minDays = DAYS_QUERY_MIN,
}: DaysQueryOptions) {
  class BoundedDaysQueryDto {
    @ApiPropertyOptional({
      description: `Size of the window in days, today included (${minDays}-${maxDays}). Defaults to ${defaultDays}.`,
      minimum: minDays,
      maximum: maxDays,
      default: defaultDays,
    })
    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(minDays)
    @Max(maxDays)
    days: number = defaultDays;
  }
  return BoundedDaysQueryDto;
}

// Generic version (1 to DAYS_QUERY_MAX, default DAYS_QUERY_DEFAULT) for those
// who do not need their own limits.
export class DaysQueryDto extends createDaysQueryDto({
  defaultDays: DAYS_QUERY_DEFAULT,
  maxDays: DAYS_QUERY_MAX,
}) {}
