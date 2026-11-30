import { Module } from '@nestjs/common';
import { MessagesController } from './messages.controller';
import { MessagesService } from './messages.service';
import { RealtimeModule } from '../realtime/realtime.module';
import { OutboxDispatcher } from './outbox.dispatcher';
import { PushNotificationsService } from '../notifications/push-notifications.service';

@Module({
  imports: [RealtimeModule],
  controllers: [MessagesController],
  providers: [MessagesService, OutboxDispatcher, PushNotificationsService],
})
export class MessagesModule {}
