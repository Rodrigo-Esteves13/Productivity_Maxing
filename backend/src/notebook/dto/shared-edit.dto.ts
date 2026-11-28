import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { UsefulLinkDto } from './upsert-notebook-entry.dto';

// What an editor/co-owner can change in a shared entry: only the text
// (title, notes, useful links). Whiteboard, tables, photos and attachments
// remain owner only: changing them through a share would require a full
// editor outside the owner account.
export class SharedEditDto {
  @ApiPropertyOptional({ example: 'Aula 12 - normalizacao' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(50000)
  textContent?: string;

  @ApiPropertyOptional({ type: [UsefulLinkDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => UsefulLinkDto)
  usefulLinks?: UsefulLinkDto[];

  @ApiPropertyOptional({
    description: 'Message for the owner (only used when proposing changes).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;

  @ApiPropertyOptional({
    description:
      'updatedAt of the version being edited (co-owner direct edits). If the entry changed since, the API answers 409.',
  })
  @IsOptional()
  @IsDateString()
  baseUpdatedAt?: string;
}
