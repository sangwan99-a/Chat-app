import { Module } from '@nestjs/common';
import { MessagesController } from './messages.controller';
import { MessagesService } from './messages.service';
import { RealtimeModule } from '../realtime/realtime.module';
import { OutboxDispatcher } from './outbox.dispatcher';

@Module({
  imports: [RealtimeModule],
  controllers: [MessagesController],
  providers: [MessagesService, OutboxDispatcher],
})
export class MessagesModule {}
