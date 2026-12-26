import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { RedisService } from '../redis/redis.service';

const DEPENDENCY_PROBE_TIMEOUT_MS = 3_000;

async function probeWithin<T>(probe: Promise<T>): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      probe,
      new Promise<T>((_resolve, reject) => {
        timeout = setTimeout(() => reject(new Error('Dependency probe timed out')), DEPENDENCY_PROBE_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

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
      probeWithin(this.prisma.$queryRaw`SELECT 1`),
      probeWithin(this.redis.client.ping()),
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
