import { IsString, MaxLength, MinLength } from 'class-validator';
import {
  EMAIL_MAX_LENGTH,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from './auth-limits';
import { NormalizeEmail } from '../email.util';

// Same limits as signup (RegisterDto): a huge body never reaches Supabase.
export class LoginDto {
  // Email or just the part before the @ (e.g. student number "A047610"), resolved in
  // PasswordAuthService.resolveLoginEmail.
  @NormalizeEmail()
  @IsString()
  @MinLength(1)
  @MaxLength(EMAIL_MAX_LENGTH)
  email: string;

  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH)
  @MaxLength(PASSWORD_MAX_LENGTH)
  password: string;
}
