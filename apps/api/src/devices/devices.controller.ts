import { Controller, Delete, Get, Param, Post, UseGuards, Body } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard, AuthenticatedUser } from '../auth/jwt-auth.guard';
import { RegisterDeviceDto, RegisterPushTokenDto, UploadOneTimePreKeysDto } from './device.dto';
import { DevicesService } from './devices.service';

@Controller()
@UseGuards(JwtAuthGuard)
export class DevicesController {
  constructor(private readonly devices: DevicesService) {}

  @Post('devices')
  register(@CurrentUser() user: AuthenticatedUser, @Body() dto: RegisterDeviceDto) {
    return this.devices.register(user.id, dto);
  }

  @Post('devices/:deviceId/one-time-prekeys')
  uploadOneTimePreKeys(
    @CurrentUser() user: AuthenticatedUser,
    @Param('deviceId') deviceId: string,
    @Body() dto: UploadOneTimePreKeysDto,
  ) {
    return this.devices.uploadOneTimePreKeys(user.id, deviceId, dto);
  }

  @Get('devices/me')
  listMine(@CurrentUser() user: AuthenticatedUser) {
    return this.devices.listMine(user.id);
  }

  @Delete('devices/:deviceId')
  revoke(@CurrentUser() user: AuthenticatedUser, @Param('deviceId') deviceId: string) {
    return this.devices.revoke(user.id, deviceId);
  }

  @Post('devices/:deviceId/push-token')
  registerPushToken(@CurrentUser() user: AuthenticatedUser, @Param('deviceId') deviceId: string, @Body() dto: RegisterPushTokenDto) {
    return this.devices.registerPushToken(user.id, deviceId, dto);
  }

  @Delete('devices/:deviceId/push-token')
  clearPushToken(@CurrentUser() user: AuthenticatedUser, @Param('deviceId') deviceId: string) {
    return this.devices.clearPushToken(user.id, deviceId);
  }

  @Get('keys/:username')
  getKeyBundle(@Param('username') username: string) {
    return this.devices.getKeyBundle(username);
  }
}
