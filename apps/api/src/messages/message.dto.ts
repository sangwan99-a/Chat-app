import { IsBase64, IsIn, IsString, IsUUID, Length, Matches } from 'class-validator';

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
  @Length(4, 350_000)
  ciphertext!: string;

  @IsIn([1])
  protocolVersion = 1;
}
