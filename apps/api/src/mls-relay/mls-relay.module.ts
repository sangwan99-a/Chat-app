import { Module } from '@nestjs/common';
import { MlsRelayController } from './mls-relay.controller';
import { MlsRelayService } from './mls-relay.service';

@Module({
  controllers: [MlsRelayController],
  providers: [MlsRelayService],
})
export class MlsRelayModule {}
