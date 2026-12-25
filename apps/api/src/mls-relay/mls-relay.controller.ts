import { Controller, Get, Param, ParseUUIDPipe, Post, Query, UseGuards, Body } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../auth/current-user.decorator';
import { AuthenticatedUser, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PublishMlsRelayEventDto } from './mls-relay.dto';
import { MlsRelayService } from './mls-relay.service';

@Controller('conversations/:conversationId/mls/events')
@UseGuards(JwtAuthGuard)
export class MlsRelayController {
  constructor(private readonly relay: MlsRelayService) {}

  @Post()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  publish(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', new ParseUUIDPipe()) conversationId: string,
    @Body() dto: PublishMlsRelayEventDto,
  ) {
    return this.relay.publish(user.id, user.installationId, conversationId, dto);
  }

  @Get()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', new ParseUUIDPipe()) conversationId: string,
    @Query('after', new ParseUUIDPipe({ optional: true })) after?: string,
  ) {
    return this.relay.list(user.id, conversationId, after);
  }
}
