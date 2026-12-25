import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, UseGuards, ParseUUIDPipe } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../auth/current-user.decorator';
import { AuthenticatedUser, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { MessageReceiptDto } from './message-receipt.dto';
import { SetMessageReactionDto } from './reaction.dto';
import { MessagesService } from './messages.service';
import { SearchMessagesDto, SendMessageDto, UpdateMessageDto } from './message.dto';

@Controller('conversations/:conversationId/messages')
@UseGuards(JwtAuthGuard)
export class MessagesController {
  constructor(private readonly messages: MessagesService) {}

  @Post()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  send(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', new ParseUUIDPipe()) conversationId: string,
    @Body() dto: SendMessageDto,
  ) {
    return this.messages.send(user.id, conversationId, dto);
  }

  @Patch(':messageId')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  edit(@CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', new ParseUUIDPipe()) conversationId: string,
    @Param('messageId', new ParseUUIDPipe()) messageId: string,
    @Body() dto: UpdateMessageDto) {
    return this.messages.editMessage(user.id, conversationId, messageId, dto.content);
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

  @Get('search')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  search(@CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', new ParseUUIDPipe()) conversationId: string,
    @Query() dto: SearchMessagesDto) {
    return this.messages.searchMessages(user.id, conversationId, dto.query);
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
