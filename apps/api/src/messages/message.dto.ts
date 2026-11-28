import { IsBase64, IsIn, IsInt, IsString, IsUUID, Length, Max, Min, MaxLength, Matches } from 'class-validator';

export class SendMessageDto {
  @IsUUID()
  senderDeviceId!: string;

  @IsString()
  @Length(8, 64)
  @Matches(/^[A-Za-z0-9_-]+$/)
  clientMessageId!: string;

  @IsIn(['TEXT', 'IMAGE', 'VIDEO', 'AUDIO', 'FILE'])
  kind!: 'TEXT' | 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE';

  @IsString()
  @IsBase64()
  @MaxLength(1_400_000)
  ciphertext!: string;

  @IsInt()
  @Min(1)
  @Max(100)
  protocolVersion = 1;
}
