import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsEnum, IsIn, IsNotEmpty, IsOptional, IsString, MaxLength, Matches, IsDateString } from 'class-validator';
import { ConversationType, MemberRole } from '@prisma/client';

export class CreateConversationDto {
  @IsEnum(ConversationType)
  type!: ConversationType;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Matches(/\S/, { message: 'title must contain a non-whitespace character' })
  title?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(99)
  @ArrayUnique((username: unknown) => typeof username === 'string' ? username.toLowerCase() : username)
  @Matches(/^[a-zA-Z0-9_]{3,32}$/, { each: true })
  participantUsernames!: string[];
}

export class UpdateGroupDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  @Matches(/\S/, { message: 'title must contain a non-whitespace character' })
  title!: string;
}

export class UpdateGroupMemberRoleDto {
  @IsIn([MemberRole.ADMIN, MemberRole.MEMBER])
  role!: 'ADMIN' | 'MEMBER';
}

export class AddGroupMembersDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(99)
  @ArrayUnique((username: unknown) => typeof username === 'string' ? username.toLowerCase() : username)
  @Matches(/^[a-zA-Z0-9_]{3,32}$/, { each: true })
  usernames!: string[];
}

export class UpdateConversationPreferencesDto {
  @IsOptional()
  @IsIn([true, false])
  archived?: boolean;

  @IsOptional()
  @IsIn([true, false])
  pinned?: boolean;

  @IsOptional()
  @IsDateString()
  mutedUntil?: string | null;
}
