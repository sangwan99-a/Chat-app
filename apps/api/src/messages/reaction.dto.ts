import { IsIn, IsString } from 'class-validator';
export const ALLOWED_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🔥', '👏'] as const;
export class SetMessageReactionDto {
  @IsString()
  @IsIn(ALLOWED_REACTIONS)
  emoji!: (typeof ALLOWED_REACTIONS)[number];
}
