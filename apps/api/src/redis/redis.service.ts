import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  readonly client: Redis;
  readonly pubClient: Redis;
  readonly subClient: Redis;

  constructor(config: ConfigService) {
    const url = config.get<string>('REDIS_URL') ?? 'redis://localhost:6379';
    const options = {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableReadyCheck: true,
    };
    this.client = new Redis(url, options);
    this.pubClient = this.client.duplicate(options);
    this.subClient = this.client.duplicate(options);

    for (const connection of [this.client, this.pubClient, this.subClient]) {
      connection.on('error', (error) => this.logger.error(`Redis connection error: ${error.message}`));
    }
  }

  async onModuleInit() {
    const connections = [this.client, this.pubClient, this.subClient];
    await Promise.all(connections.map((connection) => connection.connect()));
    await Promise.all(connections.map((connection) => connection.ping()));
    this.logger.log('Connected to Redis (commands, Socket.IO publisher and subscriber)');
  }

  async onModuleDestroy() {
    const connections = [this.client, this.pubClient, this.subClient];
    await Promise.all(
      connections
        .filter((connection) => connection.status !== 'end')
        .map((connection) => connection.quit()),
    );
  }
}
