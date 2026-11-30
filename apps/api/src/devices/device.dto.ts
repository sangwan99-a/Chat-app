import {
  ArrayMaxSize,
  IsArray,
  IsBase64,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class OneTimePreKeyDto {
  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  keyId!: number;

  @IsString()
  @IsBase64()
  @MaxLength(2048)
  publicKey!: string;
}

export class RegisterDeviceDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  deviceLabel?: string;

  @IsString()
  @IsBase64()
  @MaxLength(2048)
  identityKey!: string;

  @IsString()
  @IsBase64()
  @MaxLength(2048)
  signedPreKey!: string;

  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  signedPreKeyId!: number;

  @IsString()
  @IsBase64()
  @MaxLength(2048)
  signedPreKeySignature!: string;

  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => OneTimePreKeyDto)
  oneTimePreKeys!: OneTimePreKeyDto[];
}


import { IsEnum, IsNotEmpty } from 'class-validator';

export enum PushPlatformDto {
  ANDROID = 'ANDROID',
  IOS = 'IOS',
  WEB = 'WEB',
}

export class RegisterPushTokenDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(4096)
  token!: string;

  @IsEnum(PushPlatformDto)
  platform!: PushPlatformDto;
}
