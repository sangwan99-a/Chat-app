import { IsEmail, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';

export class RegisterDto {
  @IsUUID()
  installationId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Matches(/\S/, { message: 'installationLabel must contain a non-whitespace character' })
  installationLabel?: string;

  @IsString()
  @Matches(/^[a-zA-Z0-9_]{3,32}$/)
  username!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(80)
  @Matches(/\S/, { message: 'displayName must contain a non-whitespace character' })
  displayName!: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @IsString()
  @MinLength(12)
  @MaxLength(128)
  password!: string;
}

export class LoginDto {
  @IsUUID()
  installationId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Matches(/\S/, { message: 'installationLabel must contain a non-whitespace character' })
  installationLabel?: string;

  @IsString()
  @MinLength(3)
  @MaxLength(254)
  @Matches(/\S/, { message: 'identifier must contain a non-whitespace character' })
  identifier!: string;

  @IsString()
  @MinLength(12)
  @MaxLength(128)
  password!: string;
}

export class RefreshTokenDto {
  @IsString()
  @MinLength(40)
  @MaxLength(128)
  @Matches(/^[A-Za-z0-9_-]{64}$/)
  refreshToken!: string;
}

export class LogoutDto extends RefreshTokenDto {}
export class ChangePasswordDto {
  @IsString()
  @MinLength(12)
  @MaxLength(128)
  currentPassword!: string;

  @IsString()
  @MinLength(12)
  @MaxLength(128)
  newPassword!: string;
}
