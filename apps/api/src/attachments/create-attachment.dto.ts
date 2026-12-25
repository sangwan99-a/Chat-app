import { IsInt, Max, Min } from 'class-validator';

export class CreateAttachmentDto {
  @IsInt()
  @Min(1)
  @Max(25 * 1024 * 1024)
  sizeBytes!: number;
}
