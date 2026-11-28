import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from './auth-limits';

// POST /auth/password-link - the token comes from the link sent by email (see
// PasswordLinkService) and the password is chosen on that page.
export class CompletePasswordLinkDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  token: string;

  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH, {
    message: 'Password must be at least 8 characters long.',
  })
  @MaxLength(PASSWORD_MAX_LENGTH)
  password: string;
}

// POST /auth/reset-password - end of "forgot my password". The accessToken is that
// of the recovery session Supabase opens in the browser when following the email
// link; the backend validates it with Supabase before changing the password and
// ending the other sessions (E-02).
export class CompletePasswordResetDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(4000)
  accessToken: string;

  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH, {
    message: 'Password must be at least 8 characters long.',
  })
  @MaxLength(PASSWORD_MAX_LENGTH)
  password: string;
}
