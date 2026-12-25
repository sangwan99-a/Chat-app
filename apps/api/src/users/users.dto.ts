import { IsBoolean, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class SearchUsersDto {
  @IsString()
  @MinLength(3)
  @MaxLength(32)
  @Matches(/\\S/, { message: 'query must contain a non-whitespace character' })
  query!: string;
}

export class UpdateProfileDto {
  @IsString()
  @IsNotEmpty()
  @MinLength(1)
  @MaxLength(80)
  @Matches(/\\S/, { message: 'displayName must contain a non-whitespace character' })
  displayName!: string;
}

export class UpdatePrivacySettingsDto {
  @IsBoolean()
  readReceiptsEnabled!: boolean;

  @IsOptional()
  @IsBoolean()
  showOnlineStatus?: boolean;
}
