import { IsString, MinLength, MaxLength } from 'class-validator';

export class CreateAppealDto {
  // MinLength high enough to discourage a one-line "pls unban",
  // without preventing a genuine but short request.
  @IsString()
  @MinLength(20)
  @MaxLength(2000)
  message: string;
}
