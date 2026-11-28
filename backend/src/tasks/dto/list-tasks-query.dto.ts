import { IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { CursorPaginationDto } from '../../common/dto/cursor-pagination.dto';

// periodId: omitted = active period; 'all' = all; UUID = that period
// (ownership validated in the service). Declared here because the global ValidationPipe
// uses forbidNonWhitelisted and @Query() receives the whole query.
export class ListTasksQueryDto extends CursorPaginationDto {
  @ApiPropertyOptional({ description: "Period id, or 'all'" })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  periodId?: string;

  @ApiPropertyOptional({ description: 'Only tasks carrying this tag' })
  @IsOptional()
  @IsString()
  @MaxLength(24)
  tag?: string;
}
