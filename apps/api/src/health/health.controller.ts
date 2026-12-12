import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { RedisService } from '../redis/redis.service';

@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  // Liveness deliberately avoids dependency checks so an orchestrator does not
  // restart a healthy process merely because a dependency is temporarily down.
  @Get()
  check() {
    return {
      status: 'ok',
      service: 'chat-api',
      timestamp: new Date().toISOString(),
    };
  }

  // Readiness includes every mandatory runtime dependency. Redis is required
  // for shared throttling, Socket.IO coordination and installation revocation.
  @Get('ready')
  async readiness() {
    const [postgres, redis] = await Promise.allSettled([
      this.prisma.$queryRaw`SELECT 1`,
      this.redis.client.ping(),
    ]);
    const dependencies = {
      postgres: postgres.status === 'fulfilled' ? 'ok' : 'unavailable',
      redis: redis.status === 'fulfilled' && redis.value === 'PONG' ? 'ok' : 'unavailable',
    };
    if (dependencies.postgres !== 'ok' || dependencies.redis !== 'ok') {
      throw new ServiceUnavailableException({
        status: 'not_ready',
        dependencies,
      });
    }
    return { status: 'ready', dependencies };
  }
}
