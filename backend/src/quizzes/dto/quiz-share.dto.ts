import { IsUUID } from 'class-validator';

// Friend to whom the owner sends the quiz (must be an accepted friendship).
export class ShareQuizFriendDto {
  @IsUUID()
  userId!: string;
}
