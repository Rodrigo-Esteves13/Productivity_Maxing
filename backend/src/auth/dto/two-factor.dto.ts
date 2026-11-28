import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

// 6-digit code from the app OR recovery code (xxxxx-xxxxx).
export class TwoFactorCodeDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  code: string;
}

export class TwoFactorLoginDto extends TwoFactorCodeDto {
  // Short token returned by login when the account has 2FA.
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  token: string;
}
