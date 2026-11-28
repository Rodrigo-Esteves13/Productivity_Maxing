import { IsEmail, MaxLength } from 'class-validator';
import { NormalizeEmail } from '../email.util';
import { EMAIL_MAX_LENGTH } from './auth-limits';

// Used by POST /auth/forgot-password. It deliberately only asks for the email, the
// response is always generic (see AuthService.forgotPassword), so as never to
// confirm/deny whether that email has an account.
export class ForgotPasswordDto {
  @NormalizeEmail()
  @IsEmail()
  @MaxLength(EMAIL_MAX_LENGTH)
  email: string;
}
