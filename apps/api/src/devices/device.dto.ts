import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  MinLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { IsCanonicalBase64 } from '../security/canonical-base64.validator';

export class OneTimePreKeyDto {
  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  keyId!: number;

  @IsString()
  @IsCanonicalBase64()
  @MaxLength(2048)
  @MinLength(4)
  publicKey!: string;
}

export class RegisterDeviceDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Matches(/\S/, { message: 'deviceLabel must contain a non-whitespace character' })
  deviceLabel?: string;

  @IsString()
  @IsCanonicalBase64()
  @MaxLength(2048)
  @MinLength(4)
  identityKey!: string;

  @IsString()
  @IsCanonicalBase64()
  @MaxLength(2048)
  @MinLength(4)
  signedPreKey!: string;

  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  signedPreKeyId!: number;

  @IsString()
  @IsCanonicalBase64()
  @MaxLength(2048)
  @MinLength(4)
  signedPreKeySignature!: string;

  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => OneTimePreKeyDto)
  oneTimePreKeys!: OneTimePreKeyDto[];
}

export class RotateSignedPreKeyDto {
  @IsString()
  @IsCanonicalBase64()
  @MaxLength(2048)
  @MinLength(4)
  expectedIdentityKey!: string;

  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  expectedSignedPreKeyId!: number;

  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  signedPreKeyId!: number;

  @IsString()
  @IsCanonicalBase64()
  @MaxLength(2048)
  @MinLength(4)
  signedPreKey!: string;

  @IsString()
  @IsCanonicalBase64()
  @MaxLength(2048)
  @MinLength(4)
  signedPreKeySignature!: string;
}

export class UploadOneTimePreKeysDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => OneTimePreKeyDto)
  oneTimePreKeys!: OneTimePreKeyDto[];
}
