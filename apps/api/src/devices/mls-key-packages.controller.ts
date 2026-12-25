import { Body, Controller, Get, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../auth/current-user.decorator';
import { AuthenticatedUser, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ClaimMlsKeyPackageDto, PublishMlsKeyPackagesDto } from './mls-key-package.dto';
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

  @Post('keys/:username/mls-key-package/claim')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  claim(
    @CurrentUser() user: AuthenticatedUser,
    @Param('username') username: string,
    @Body() dto: ClaimMlsKeyPackageDto,
  ) {
    return this.keyPackages.claimForUser(username, user.id, dto.claimId);
  }
}
