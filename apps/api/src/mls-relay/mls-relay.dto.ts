import { IsIn, IsInt, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';
import { IsCanonicalBase64 } from '../security/canonical-base64.validator';

export class PublishMlsRelayEventDto {
  @IsUUID()
  senderDeviceId!: string;

  @IsString()
  @Length(8, 64)
  @Matches(/^[A-Za-z0-9_-]+$/)
  clientEventId!: string;

  @IsIn(['WELCOME', 'COMMIT'])
  eventType!: 'WELCOME' | 'COMMIT';

  @IsInt()
  @Min(0)
  @Max(2_147_483_647)
  epoch!: number;

  @IsString()
  @Matches(/^[a-f0-9]{64}$/)
  payloadSha256!: string;

  @IsString()
  @IsCanonicalBase64()
  @Length(4, 349_528)
  payload!: string;
}
