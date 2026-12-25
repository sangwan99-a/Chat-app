import { IsArray, ArrayMinSize, ArrayMaxSize, IsBase64, IsString, MaxLength, MinLength } from 'class-validator';

export class PublishMlsKeyPackagesDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @IsBase64({}, { each: true })
  @MinLength(4, { each: true })
  @MaxLength(32768, { each: true })
  keyPackages!: string[];
}
