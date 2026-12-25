import { Body, Controller, Delete, Get, Param, Post, Put, Query, UseGuards, ParseUUIDPipe, ServiceUnavailableException } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../auth/current-user.decorator';
import { AuthenticatedUser, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { MessageReceiptDto } from './message-receipt.dto';
import { SetMessageReactionDto } from './reaction.dto';
import { MessagesService } from './messages.service';
import { SendMessageDto } from './message.dto';

@Controller('conversations/:conversationId/messages')
@UseGuards(JwtAuthGuard)
export class MessagesController {
  constructor(private readonly messages: MessagesService) {}

  @Post()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  send(@Body() _dto: SendMessageDto): never {
    // Fail closed until a reviewed client E2EE provider is integrated and the
    // server can rely on the documented encrypted-envelope contract. Base64
    // validation alone cannot distinguish ciphertext from encoded plaintext.
    throw new ServiceUnavailableException(
      'Encrypted message delivery is not enabled yet. Keep content in a local draft until end-to-end encryption is available.',
    );
  }

  @Delete(':messageId')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  delete(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', new ParseUUIDPipe()) conversationId: string,
    @Param('messageId', new ParseUUIDPipe()) messageId: string,
  ) {
    return this.messages.deleteMessage(user.id, conversationId, messageId);
  }

  @Put(':messageId/reaction')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  setReaction(@CurrentUser() user: AuthenticatedUser, @Param('conversationId', new ParseUUIDPipe()) conversationId: string, @Param('messageId', new ParseUUIDPipe()) messageId: string, @Body() dto: SetMessageReactionDto) {
    return this.messages.setReaction(user.id, conversationId, messageId, dto);
  }
  @Delete(':messageId/reaction')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  removeReaction(@CurrentUser() user: AuthenticatedUser, @Param('conversationId', new ParseUUIDPipe()) conversationId: string, @Param('messageId', new ParseUUIDPipe()) messageId: string) {
    return this.messages.removeReaction(user.id, conversationId, messageId);
  }
  @Put(':messageId/pin')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  pin(@CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', new ParseUUIDPipe()) conversationId: string,
    @Param('messageId', new ParseUUIDPipe()) messageId: string) {
    return this.messages.setPinned(user.id, conversationId, messageId, true);
  }

  @Delete(':messageId/pin')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  unpin(@CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', new ParseUUIDPipe()) conversationId: string,
    @Param('messageId', new ParseUUIDPipe()) messageId: string) {
    return this.messages.setPinned(user.id, conversationId, messageId, false);
  }

  @Post(':messageId/receipt')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  receipt(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', new ParseUUIDPipe()) conversationId: string,
    @Param('messageId', new ParseUUIDPipe()) messageId: string,
    @Body() dto: MessageReceiptDto,
  ) {
    return this.messages.recordReceipt(user.id, conversationId, messageId, dto.status);
  }

  @Get('pinned')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  listPinned(@CurrentUser() user: AuthenticatedUser, @Param('conversationId', new ParseUUIDPipe()) conversationId: string) {
    return this.messages.listPinned(user.id, conversationId);
  }

  @Get()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', new ParseUUIDPipe()) conversationId: string,
    @Query('before', new ParseUUIDPipe({ optional: true })) before?: string,
  ) {
    return this.messages.list(user.id, conversationId, before);
  }
}
