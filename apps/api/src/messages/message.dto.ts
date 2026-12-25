import { IsIn, IsString, IsUUID, Length, Matches } from 'class-validator';
import { IsCanonicalBase64 } from '../security/canonical-base64.validator';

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
  @IsCanonicalBase64()
  @Length(4, 349_528)
  ciphertext!: string;

  @IsIn([1])
  protocolVersion = 1;
}
