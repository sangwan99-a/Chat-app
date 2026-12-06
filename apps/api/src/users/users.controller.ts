import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import { AuthenticatedUser, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { SearchUsersDto, UpdatePrivacySettingsDto, UpdateProfileDto } from './users.dto';
import { UsersService } from './users.service';
import { Throttle } from '@nestjs/throttler';

@Controller('users')
@UseGuards(JwtAuthGuard)
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Patch('me')
  updateProfile(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpdateProfileDto) {
    return this.users.updateProfile(user.id, dto.displayName);
  }

  @Patch('me/privacy')
  updatePrivacySettings(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpdatePrivacySettingsDto) {
    return this.users.updatePrivacySettings(user.id, dto.readReceiptsEnabled, dto.showOnlineStatus);
  }

  @Get('me/export')
  @Throttle({ default: { limit: 2, ttl: 60_000 } })
  @Header('Cache-Control', 'private, no-store, max-age=0')
  @Header('Pragma', 'no-cache')
  exportMyData(@CurrentUser() user: AuthenticatedUser) {
    return this.users.exportMyData(user.id);
  }

  @Get('blocks')
  listBlocked(@CurrentUser() user: AuthenticatedUser) {
    return this.users.listBlocked(user.id);
  }

  @Post('blocks/:username')
  block(@CurrentUser() user: AuthenticatedUser, @Param('username') username: string) {
    return this.users.block(user.id, username);
  }

  @Delete('blocks/:username')
  unblock(@CurrentUser() user: AuthenticatedUser, @Param('username') username: string) {
    return this.users.unblock(user.id, username);
  }

  @Get('search')
  search(@CurrentUser() user: AuthenticatedUser, @Query() dto: SearchUsersDto) {
    return this.users.search(user.id, dto.query);
  }
}
