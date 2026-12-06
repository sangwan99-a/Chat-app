import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import { AuthenticatedUser, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AddGroupMembersDto, CreateConversationDto, UpdateConversationPreferencesDto, UpdateGroupDto, UpdateGroupMemberRoleDto } from './conversation.dto';
import { ConversationsService } from './conversations.service';

@Controller('conversations')
@UseGuards(JwtAuthGuard)
export class ConversationsController {
  constructor(private readonly conversations: ConversationsService) {}

  @Post()
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateConversationDto) {
    return this.conversations.create(user.id, dto);
  }

  @Get()
  listMine(@CurrentUser() user: AuthenticatedUser) {
    return this.conversations.listMine(user.id);
  }

  @Patch(':conversationId/preferences')
  updatePreferences(@CurrentUser() user: AuthenticatedUser, @Param('conversationId') id: string,
    @Body() dto: UpdateConversationPreferencesDto) {
    return this.conversations.updatePreferences(user.id, id, dto.archived, dto.mutedUntil, dto.pinned);
  }

  @Patch(':conversationId/group')
  updateGroup(@CurrentUser() user: AuthenticatedUser, @Param('conversationId') id: string,
    @Body() dto: UpdateGroupDto) {
    return this.conversations.updateGroup(user.id, id, dto.title);
  }

  @Post(':conversationId/members')
  addGroupMembers(@CurrentUser() user: AuthenticatedUser, @Param('conversationId') id: string,
    @Body() dto: AddGroupMembersDto) {
    return this.conversations.addGroupMembers(user.id, id, dto);
  }

  @Patch(':conversationId/members/:username/role')
  updateGroupMemberRole(@CurrentUser() user: AuthenticatedUser, @Param('conversationId') id: string,
    @Param('username') username: string, @Body() dto: UpdateGroupMemberRoleDto) {
    return this.conversations.updateGroupMemberRole(user.id, id, username, dto.role);
  }

  @Delete(':conversationId/members/:username')
  removeGroupMember(@CurrentUser() user: AuthenticatedUser, @Param('conversationId') id: string,
    @Param('username') username: string) {
    return this.conversations.removeGroupMember(user.id, id, username);
  }
}
