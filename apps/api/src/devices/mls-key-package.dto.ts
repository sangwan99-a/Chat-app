import { IsArray, ArrayMinSize, ArrayMaxSize, IsString, Matches, MaxLength, MinLength, Length } from 'class-validator';
import { IsCanonicalBase64 } from '../security/canonical-base64.validator';

export class PublishMlsKeyPackagesDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @IsCanonicalBase64({ each: true })
  @MinLength(4, { each: true })
  @MaxLength(32768, { each: true })
  keyPackages!: string[];
}


export class ClaimMlsKeyPackageDto {
  @IsString()
  @Length(8, 64)
  @Matches(/^[A-Za-z0-9_-]+$/)
  claimId!: string;
}
