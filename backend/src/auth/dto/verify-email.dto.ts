import { IsEmail, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { NormalizeEmail } from '../email.util';
import { EMAIL_MAX_LENGTH } from './auth-limits';

// POST /auth/verify-email - the token comes from the link sent by email.
export class VerifyEmailDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  token: string;
}

// POST /auth/resend-verification - only the email; the response is always generic
// (never confirms whether the email has an account).
export class ResendVerificationDto {
  @NormalizeEmail()
  @IsEmail()
  @MaxLength(EMAIL_MAX_LENGTH)
  email: string;
}
