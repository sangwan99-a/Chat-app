import { Body, Controller, Delete, Get, Param, Post, Put, Query, UseGuards, ParseUUIDPipe } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import { AuthenticatedUser, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { MessageReceiptDto } from './message-receipt.dto';
import { SendMessageDto } from './message.dto';
import { SetMessageReactionDto } from './reaction.dto';
import { MessagesService } from './messages.service';

@Controller('conversations/:conversationId/messages')
@UseGuards(JwtAuthGuard)
export class MessagesController {
  constructor(private readonly messages: MessagesService) {}

  @Post()
  send(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', new ParseUUIDPipe()) conversationId: string,
    @Body() dto: SendMessageDto,
  ) {
    return this.messages.send(user.id, user.installationId, conversationId, dto);
  }

  @Delete(':messageId')
  delete(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', new ParseUUIDPipe()) conversationId: string,
    @Param('messageId', new ParseUUIDPipe()) messageId: string,
  ) {
    return this.messages.deleteMessage(user.id, conversationId, messageId);
  }

  @Put(':messageId/reaction')
  setReaction(@CurrentUser() user: AuthenticatedUser, @Param('conversationId', new ParseUUIDPipe()) conversationId: string, @Param('messageId', new ParseUUIDPipe()) messageId: string, @Body() dto: SetMessageReactionDto) {
    return this.messages.setReaction(user.id, conversationId, messageId, dto);
  }
  @Delete(':messageId/reaction')
  removeReaction(@CurrentUser() user: AuthenticatedUser, @Param('conversationId', new ParseUUIDPipe()) conversationId: string, @Param('messageId', new ParseUUIDPipe()) messageId: string) {
    return this.messages.removeReaction(user.id, conversationId, messageId);
  }
  @Put(':messageId/pin')
  pin(@CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', new ParseUUIDPipe()) conversationId: string,
    @Param('messageId', new ParseUUIDPipe()) messageId: string) {
    return this.messages.setPinned(user.id, conversationId, messageId, true);
  }

  @Delete(':messageId/pin')
  unpin(@CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', new ParseUUIDPipe()) conversationId: string,
    @Param('messageId', new ParseUUIDPipe()) messageId: string) {
    return this.messages.setPinned(user.id, conversationId, messageId, false);
  }

  @Post(':messageId/receipt')
  receipt(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', new ParseUUIDPipe()) conversationId: string,
    @Param('messageId', new ParseUUIDPipe()) messageId: string,
    @Body() dto: MessageReceiptDto,
  ) {
    return this.messages.recordReceipt(user.id, conversationId, messageId, dto.status);
  }

  @Get('pinned')
  listPinned(@CurrentUser() user: AuthenticatedUser, @Param('conversationId', new ParseUUIDPipe()) conversationId: string) {
    return this.messages.listPinned(user.id, conversationId);
  }

  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', new ParseUUIDPipe()) conversationId: string,
    @Query('before', new ParseUUIDPipe({ optional: true })) before?: string,
  ) {
    return this.messages.list(user.id, conversationId, before);
  }
}
