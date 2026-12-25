import { Body, Controller, Get, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../auth/current-user.decorator';
import { AuthenticatedUser, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PublishMlsKeyPackagesDto } from './mls-key-package.dto';
import { MlsKeyPackagesService } from './mls-key-packages.service';

@Controller()
@UseGuards(JwtAuthGuard)
export class MlsKeyPackagesController {
  constructor(private readonly keyPackages: MlsKeyPackagesService) {}

  @Post('devices/:deviceId/mls-key-packages')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  publish(
    @CurrentUser() user: AuthenticatedUser,
    @Param('deviceId', new ParseUUIDPipe()) deviceId: string,
    @Body() dto: PublishMlsKeyPackagesDto,
  ) {
    return this.keyPackages.publish(user.id, user.installationId, deviceId, dto);
  }

  @Get('keys/:username/mls-key-package')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  claim(@Param('username') username: string) {
    return this.keyPackages.claimForUser(username);
  }
}
