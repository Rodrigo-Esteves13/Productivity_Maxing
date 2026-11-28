import {
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Role } from '@prisma/client';

// Used by PATCH /users/:id, only an ADMIN gets here (see users.controller).
// On purpose it does not include email or avatarUrl: changing another person's email
// without going through the verification flow would be an account takeover vector, and
// the avatar can still only be changed by its owner (real upload,
// via POST /auth/me/avatar).
export class UpdateUserDto {
  @ApiPropertyOptional({ example: 'Rodrigo Esteves' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name?: string;

  @ApiPropertyOptional({ enum: Role, example: Role.USER })
  @IsOptional()
  @IsEnum(Role)
  role?: Role;
}
