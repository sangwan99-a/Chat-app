import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard, AuthenticatedUser } from '../auth/jwt-auth.guard';
import { RegisterDeviceDto, RotateSignedPreKeyDto, UploadOneTimePreKeysDto } from './device.dto';
import { DevicesService } from './devices.service';

@Controller()
@UseGuards(JwtAuthGuard)
export class DevicesController {
  constructor(private readonly devices: DevicesService) {}

  @Post('devices')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  register(@CurrentUser() user: AuthenticatedUser, @Body() dto: RegisterDeviceDto) {
    return this.devices.register(user.id, user.installationId, dto);
  }

  @Post('devices/:deviceId/signed-prekey')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  rotateSignedPreKey(
    @CurrentUser() user: AuthenticatedUser,
    @Param('deviceId', new ParseUUIDPipe()) deviceId: string,
    @Body() dto: RotateSignedPreKeyDto,
  ) {
    return this.devices.rotateSignedPreKey(user.id, deviceId, dto);
  }

  @Post('devices/:deviceId/one-time-prekeys')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  uploadOneTimePreKeys(
    @CurrentUser() user: AuthenticatedUser,
    @Param('deviceId', new ParseUUIDPipe()) deviceId: string,
    @Body() dto: UploadOneTimePreKeysDto,
  ) {
    return this.devices.uploadOneTimePreKeys(user.id, deviceId, dto);
  }

  @Get('devices/me')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  listMine(@CurrentUser() user: AuthenticatedUser) {
    return this.devices.listMine(user.id);
  }

  @Delete('devices/:deviceId')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  revoke(@CurrentUser() user: AuthenticatedUser, @Param('deviceId', new ParseUUIDPipe()) deviceId: string) {
    return this.devices.revoke(user.id, deviceId);
  }

  @Get('installations/me')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  listInstallations(@CurrentUser() user: AuthenticatedUser) {
    return this.devices.listInstallations(user.id);
  }

  @Post('installations/revoke-others')
  @Throttle({ default: { limit: 2, ttl: 60_000 } })
  revokeOtherInstallations(@CurrentUser() user: AuthenticatedUser) {
    return this.devices.revokeOtherInstallations(user.id, user.installationId);
  }

  @Delete('installations/:installationId')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  revokeInstallation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('installationId', new ParseUUIDPipe()) installationId: string,
  ) {
    return this.devices.revokeInstallation(user.id, installationId);
  }

  @Get('keys/:username')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  getKeyBundle(@CurrentUser() user: AuthenticatedUser, @Param('username') username: string) {
    return this.devices.getKeyBundle(user.id, username);
  }
}
