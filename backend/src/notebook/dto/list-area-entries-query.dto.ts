import { IsUUID } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { CursorPaginationDto } from '../../common/dto/cursor-pagination.dto';

// areaId required (as before, with ParseUUIDPipe); declared here because the
// global ValidationPipe uses forbidNonWhitelisted and @Query() receives everything.
export class ListAreaEntriesQueryDto extends CursorPaginationDto {
  @ApiProperty()
  @IsUUID()
  areaId!: string;
}
