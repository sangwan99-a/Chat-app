import { IsString, MaxLength, MinLength } from 'class-validator';

export class SearchUsersDto {
  @IsString()
  @MinLength(3)
  @MaxLength(32)
  query!: string;
}
