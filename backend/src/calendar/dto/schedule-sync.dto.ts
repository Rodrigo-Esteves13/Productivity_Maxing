import { Transform } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export const MIN_SYNC_DAYS = 1;
export const MAX_SYNC_DAYS = 14;
// Fixed sync window: the client does not choose it (it was a choice
// that made no sense for the user). Two weeks cover the study plan.
export const DEFAULT_SYNC_DAYS = 14;

export class ScheduleSyncDto {
  @ApiPropertyOptional({
    example: 7,
    description: 'How many days ahead (starting today) to sync, 1 to 14.',
  })
  @IsOptional()
  @IsInt()
  @Min(MIN_SYNC_DAYS)
  @Max(MAX_SYNC_DAYS)
  days?: number;
}

// ?days= of the preview: out of range or non-numeric is not a 400, it is
// adjusted (as in StudyPlanController).
export class ScheduleSyncPreviewQueryDto {
  @ApiPropertyOptional({ example: 7 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    const parsed = Number(value);
    return Number.isFinite(parsed)
      ? Math.min(Math.max(Math.trunc(parsed), MIN_SYNC_DAYS), MAX_SYNC_DAYS)
      : DEFAULT_SYNC_DAYS;
  })
  @IsInt()
  days: number = DEFAULT_SYNC_DAYS;
}
