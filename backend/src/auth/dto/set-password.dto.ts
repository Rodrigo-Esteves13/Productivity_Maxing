import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from './auth-limits';

// Used by PATCH /auth/me/password. Serves both to "add" a password to an
// OAuth-only account and to change the password of an account that already had one.
// If the account already has a password, the current one is required (see
// PasswordAuthService.setPassword): a stolen session is not enough to take over
// the account by changing the password.
export class SetPasswordDto {
  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH, {
    message: 'Password must be at least 8 characters long.',
  })
  @MaxLength(PASSWORD_MAX_LENGTH)
  password: string;

  @IsOptional()
  @IsString()
  @MaxLength(PASSWORD_MAX_LENGTH)
  currentPassword?: string;
}
