import { IsBoolean, IsNotEmpty, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class SearchUsersDto {
  @IsString()
  @MinLength(3)
  @MaxLength(32)
  query!: string;
}

export class UpdateProfileDto {
  @IsString()
  @IsNotEmpty()
  @MinLength(1)
  @MaxLength(80)
  displayName!: string;
}

export class UpdatePrivacySettingsDto {
  @IsBoolean()
  readReceiptsEnabled!: boolean;

  @IsOptional()
  @IsBoolean()
  showOnlineStatus?: boolean;
}
