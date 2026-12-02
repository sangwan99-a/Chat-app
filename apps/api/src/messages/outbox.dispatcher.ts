import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

@Injectable()
export class OutboxDispatcher implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboxDispatcher.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => { void this.dispatchPending(); }, 1_000);
    this.timer.unref?.();
    void this.dispatchPending();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async dispatchPending() {
    if (this.running) return;
    this.running = true;
    try {
      const now = new Date();
      const events = await this.prisma.outboxEvent.findMany({
        where: { processedAt: null, nextAttemptAt: { lte: now } },
        orderBy: { createdAt: 'asc' },
        take: 50,
      });
      for (const event of events) {
        const claim = await this.prisma.outboxEvent.updateMany({
          where: { id: event.id, processedAt: null, attempts: event.attempts, nextAttemptAt: { lte: now } },
          data: { attempts: { increment: 1 }, nextAttemptAt: new Date(now.getTime() + 30_000) },
        });
        if (claim.count !== 1) continue;
        try {
          const payload = event.payload as Record<string, unknown>;
          if (event.eventType === 'message:new') {
            if (!this.realtime.publishMessage(event.aggregateId, payload)) throw new Error('Socket.IO server is unavailable');
          } else if (event.eventType === 'message:receipt') {
            if (!this.realtime.publishReceipt(event.aggregateId, payload)) throw new Error('Socket.IO server is unavailable');
          } else if (event.eventType === 'message:deleted') {
            if (!this.realtime.publishMessageDeleted(event.aggregateId, payload)) throw new Error('Socket.IO server is unavailable');
          } else if (event.eventType === 'message:reaction') {
            if (!this.realtime.publishReaction(event.aggregateId, payload)) throw new Error('Socket.IO server is unavailable');
          } else if (event.eventType === 'message:pinned') {
            if (!this.realtime.publishPinned(event.aggregateId, payload)) throw new Error('Socket.IO server is unavailable');
          } else {
            this.logger.warn(`Unknown outbox event type: ${event.eventType}`);
          }
          await this.prisma.outboxEvent.update({
            where: { id: event.id },
            data: { processedAt: new Date() },
          });
        } catch (error) {
          const delayMs = Math.min(30_000 * (2 ** Math.min(event.attempts, 6)), 30 * 60_000);
          await this.prisma.outboxEvent.updateMany({
            where: { id: event.id, processedAt: null },
            data: { nextAttemptAt: new Date(Date.now() + delayMs) },
          });
          this.logger.error(`Outbox event ${event.id} dispatch failed`, error instanceof Error ? error.stack : String(error));
        }
      }
    } catch (error) {
      this.logger.error('Outbox polling failed', error instanceof Error ? error.stack : String(error));
    } finally {
      this.running = false;
    }
  }
}
