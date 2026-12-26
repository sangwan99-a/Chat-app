import { IsArray, ArrayMinSize, ArrayMaxSize, IsString, Matches, MaxLength, MinLength, Length } from 'class-validator';
import { IsCanonicalBase64 } from '../security/canonical-base64.validator';
import { MAX_MLS_KEY_PACKAGE_BASE64_LENGTH, MAX_MLS_KEY_PACKAGE_COUNT } from '../security/request-body-limits';

export class PublishMlsKeyPackagesDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_MLS_KEY_PACKAGE_COUNT)
  @IsString({ each: true })
  @IsCanonicalBase64({ each: true })
  @MinLength(4, { each: true })
  @MaxLength(MAX_MLS_KEY_PACKAGE_BASE64_LENGTH, { each: true })
  keyPackages!: string[];
}


export class ClaimMlsKeyPackageDto {
  @IsString()
  @Length(8, 64)
  @Matches(/^[A-Za-z0-9_-]+$/)
  claimId!: string;
}
