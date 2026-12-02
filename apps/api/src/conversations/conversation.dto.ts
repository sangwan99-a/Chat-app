import { ArrayMaxSize, ArrayMinSize, IsArray, IsEnum, IsIn, IsNotEmpty, IsOptional, IsString, MaxLength, Matches } from 'class-validator';
import { ConversationType, MemberRole } from '@prisma/client';

export class CreateConversationDto {
  @IsEnum(ConversationType)
  type!: ConversationType;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  title?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(99)
  @Matches(/^[a-zA-Z0-9_]{3,32}$/, { each: true })
  participantUsernames!: string[];
}

export class UpdateGroupDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  title!: string;
}

export class UpdateGroupMemberRoleDto {
  @IsIn([MemberRole.ADMIN, MemberRole.MEMBER])
  role!: MemberRole.ADMIN | MemberRole.MEMBER;
}

export class AddGroupMembersDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(99)
  @Matches(/^[a-zA-Z0-9_]{3,32}$/, { each: true })
  usernames!: string[];
}
