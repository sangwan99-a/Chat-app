import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../auth/current-user.decorator';
import { AuthenticatedUser, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AddGroupMembersDto, CreateConversationDto, UpdateConversationPreferencesDto, UpdateGroupDto, UpdateGroupMemberRoleDto } from './conversation.dto';
import { ConversationsService } from './conversations.service';

@Controller('conversations')
@UseGuards(JwtAuthGuard)
export class ConversationsController {
  constructor(private readonly conversations: ConversationsService) {}

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateConversationDto) {
    return this.conversations.create(user.id, dto);
  }

  @Get()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  listMine(@CurrentUser() user: AuthenticatedUser) {
    return this.conversations.listMine(user.id);
  }

  @Patch(':conversationId/preferences')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  updatePreferences(@CurrentUser() user: AuthenticatedUser, @Param('conversationId', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateConversationPreferencesDto) {
    return this.conversations.updatePreferences(user.id, id, dto.archived, dto.mutedUntil, dto.pinned);
  }

  @Patch(':conversationId/group')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  updateGroup(@CurrentUser() user: AuthenticatedUser, @Param('conversationId', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateGroupDto) {
    return this.conversations.updateGroup(user.id, id, dto.title);
  }

  @Post(':conversationId/members')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  addGroupMembers(@CurrentUser() user: AuthenticatedUser, @Param('conversationId', new ParseUUIDPipe()) id: string,
    @Body() dto: AddGroupMembersDto) {
    return this.conversations.addGroupMembers(user.id, id, dto);
  }

  @Patch(':conversationId/members/:username/role')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  updateGroupMemberRole(@CurrentUser() user: AuthenticatedUser, @Param('conversationId', new ParseUUIDPipe()) id: string,
    @Param('username') username: string, @Body() dto: UpdateGroupMemberRoleDto) {
    return this.conversations.updateGroupMemberRole(user.id, id, username, dto.role);
  }

  @Post(':conversationId/leave')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  leaveGroup(@CurrentUser() user: AuthenticatedUser, @Param('conversationId', new ParseUUIDPipe()) id: string) {
    return this.conversations.leaveGroup(user.id, id);
  }

  @Patch(':conversationId/owner/:username')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  transferOwnership(@CurrentUser() user: AuthenticatedUser, @Param('conversationId', new ParseUUIDPipe()) id: string,
    @Param('username') username: string) {
    return this.conversations.transferGroupOwnership(user.id, id, username);
  }

  @Delete(':conversationId/members/:username')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  removeGroupMember(@CurrentUser() user: AuthenticatedUser, @Param('conversationId', new ParseUUIDPipe()) id: string,
    @Param('username') username: string) {
    return this.conversations.removeGroupMember(user.id, id, username);
  }
}
