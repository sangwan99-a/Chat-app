import { createHash } from 'node:crypto';
import {
  BadRequestException, ConflictException, ForbiddenException, Injectable,
  NotFoundException, ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { PublishMlsRelayEventDto } from './mls-relay.dto';

const MAX_EVENT_BYTES = 256 * 1024;
const RETENTION_DAYS = 30;

@Injectable()
export class MlsRelayService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  private assertEnabled(): void {
    if (this.config.get<string>('MLS_RELAY_ENABLED') !== 'true') {
      throw new ServiceUnavailableException('MLS control-event relay is not enabled.');
    }
  }

  async publish(
    userId: string,
    installationId: string,
    conversationId: string,
    dto: PublishMlsRelayEventDto,
  ) {
    this.assertEnabled();
    const payload = Buffer.from(dto.payload, 'base64');
    if (payload.length === 0 || payload.length > MAX_EVENT_BYTES ||
        payload.toString('base64') !== dto.payload) {
      throw new BadRequestException('MLS event must be canonical Base64 and between 1 byte and 256 KiB.');
    }
    const digest = createHash('sha256').update(payload).digest('hex');
    if (digest !== dto.payloadSha256) {
      throw new BadRequestException('MLS event payload digest does not match its bytes.');
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        // Match message-write lock order: membership, installation, device.
        const membership = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Membership"
          WHERE "conversationId" = ${conversationId}::uuid AND "userId" = ${userId}::uuid
            AND "leftAt" IS NULL FOR SHARE`;
        if (membership.length === 0) {
          throw new ForbiddenException('You are not an active member of this conversation.');
        }
        const installation = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "ClientInstallation"
          WHERE "id" = ${installationId}::uuid AND "userId" = ${userId}::uuid
            AND "revokedAt" IS NULL FOR SHARE`;
        if (installation.length === 0) {
          throw new ForbiddenException('An active client installation is required.');
        }
        const device = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Device"
          WHERE "id" = ${dto.senderDeviceId}::uuid AND "userId" = ${userId}::uuid
            AND "installationId" = ${installationId}::uuid AND "revokedAt" IS NULL
          FOR SHARE`;
        if (device.length === 0) {
          throw new ForbiddenException('An active device linked to this installation is required.');
        }

        // Client-generated IDs make retries safe when the server committed an
        // event but the response was lost. A reused ID with different content
        // or a different sender is a hard conflict, never an overwrite.
        const prior = await tx.mlsRelayEvent.findFirst({
          where: { conversationId, clientEventId: dto.clientEventId },
          select: {
            id: true, conversationId: true, senderId: true, senderDeviceId: true,
            clientEventId: true, eventType: true, epoch: true, payloadSha256: true,
            payload: true, createdAt: true,
          },
        });
        if (prior) {
          // Validate persisted bytes before interpreting an idempotent mismatch.
          // Corrupt server state is an availability/integrity failure, not a
          // client-side ID conflict.
          const wireEvent = this.toWireEvent(prior);
          if (this.matchesPublish(prior, userId, dto.senderDeviceId, dto, digest, payload)) {
            return wireEvent;
          }
          throw new ConflictException('This MLS client event ID has already been used for different content.');
        }

        const event = await tx.mlsRelayEvent.create({
          data: {
            conversationId,
            senderId: userId,
            senderDeviceId: dto.senderDeviceId,
            clientEventId: dto.clientEventId,
            eventType: dto.eventType,
            epoch: dto.epoch,
            payloadSha256: digest,
            payload,
          },
          select: {
            id: true, conversationId: true, senderId: true, senderDeviceId: true,
            clientEventId: true, eventType: true, epoch: true, payloadSha256: true,
            payload: true, createdAt: true,
          },
        });
        return this.toWireEvent(event);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        // Another request may have won the unique-key race after our precheck.
        // Recover only if it is byte-for-byte the same logical event.
        const prior = await this.prisma.$transaction(async (tx) => {
          // The unique-key race happens after the first transaction rolls back.
          // Re-authorize under locks before returning any previously stored bytes.
          const membership = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Membership"
            WHERE "conversationId" = ${conversationId}::uuid AND "userId" = ${userId}::uuid
              AND "leftAt" IS NULL FOR SHARE`;
          if (membership.length === 0) {
            throw new ForbiddenException('You are not an active member of this conversation.');
          }
          const installation = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "ClientInstallation"
            WHERE "id" = ${installationId}::uuid AND "userId" = ${userId}::uuid
              AND "revokedAt" IS NULL FOR SHARE`;
          if (installation.length === 0) {
            throw new ForbiddenException('An active client installation is required.');
          }
          const device = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Device"
            WHERE "id" = ${dto.senderDeviceId}::uuid AND "userId" = ${userId}::uuid
              AND "installationId" = ${installationId}::uuid AND "revokedAt" IS NULL
            FOR SHARE`;
          if (device.length === 0) {
            throw new ForbiddenException('An active device linked to this installation is required.');
          }
          return tx.mlsRelayEvent.findFirst({
            where: { conversationId, clientEventId: dto.clientEventId },
            select: {
              id: true, conversationId: true, senderId: true, senderDeviceId: true,
              clientEventId: true, eventType: true, epoch: true, payloadSha256: true,
              payload: true, createdAt: true,
            },
          });
        });
        if (prior) {
          const wireEvent = this.toWireEvent(prior);
          if (this.matchesPublish(prior, userId, dto.senderDeviceId, dto, digest, payload)) {
            return wireEvent;
          }
        }
        throw new ConflictException('This MLS client event ID has already been used for different content.');
      }
      throw error;
    }
  }

  async list(userId: string, conversationId: string, after?: string) {
    this.assertEnabled();
    return this.prisma.$transaction(async (tx) => {
      // Keep membership active for the entire page read. A concurrent leave
      // or removal must wait until this bounded read completes.
      const membership = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Membership"
        WHERE "conversationId" = ${conversationId}::uuid AND "userId" = ${userId}::uuid
          AND "leftAt" IS NULL FOR SHARE`;
      if (membership.length === 0) {
        throw new ForbiddenException('You are not an active member of this conversation.');
      }

      let cursor: { id: string } | undefined;
      if (after) {
        const found = await tx.mlsRelayEvent.findFirst({
          where: { id: after, conversationId },
          select: { id: true },
        });
        if (!found) throw new NotFoundException('MLS relay cursor was not found.');
        cursor = { id: found.id };
      }
      const rows = await tx.mlsRelayEvent.findMany({
        where: { conversationId },
        ...(cursor ? { cursor, skip: 1 } : {}),
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: 51,
        select: {
          id: true, conversationId: true, senderId: true, senderDeviceId: true,
          clientEventId: true, eventType: true, epoch: true, payloadSha256: true,
          payload: true, createdAt: true,
        },
      });
      const hasMore = rows.length > 50;
      const page = hasMore ? rows.slice(0, 50) : rows;
      return {
        events: page.map((row) => this.toWireEvent(row)),
        nextCursor: hasMore ? page[page.length - 1].id : null,
      };
    });
  }

  private matchesPublish(
    event: {
      senderId: string; senderDeviceId: string; clientEventId: string;
      eventType: string; epoch: number; payloadSha256: string; payload: Uint8Array;
    },
    userId: string,
    senderDeviceId: string,
    dto: PublishMlsRelayEventDto,
    digest: string,
    payload: Buffer,
  ): boolean {
    return event.senderId === userId &&
      event.senderDeviceId === senderDeviceId &&
      event.clientEventId === dto.clientEventId &&
      event.eventType === dto.eventType &&
      event.epoch === dto.epoch &&
      event.payloadSha256.trim() === digest &&
      Buffer.from(event.payload).equals(payload);
  }

  private toWireEvent(event: {
    id: string; conversationId: string; senderId: string; senderDeviceId: string;
    clientEventId: string; eventType: string; epoch: number; payloadSha256: string;
    payload: Uint8Array; createdAt: Date;
  }) {
    // Database bytes are untrusted on every read, including idempotent publish
    // recovery. Never relay corrupted or oversized persisted control events.
    const payload = Buffer.from(event.payload);
    const digest = createHash('sha256').update(payload).digest('hex');
    if (payload.length === 0 || payload.length > MAX_EVENT_BYTES ||
        event.payloadSha256.trim() !== digest) {
      throw new ServiceUnavailableException('Stored MLS relay event failed integrity validation.');
    }
    return {
      id: event.id,
      conversationId: event.conversationId,
      senderId: event.senderId,
      senderDeviceId: event.senderDeviceId,
      clientEventId: event.clientEventId,
      eventType: event.eventType,
      epoch: event.epoch,
      payloadSha256: event.payloadSha256.trim(),
      payload: payload.toString('base64'),
      createdAt: event.createdAt,
    };
  }

  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async purgeExpiredEvents(): Promise<void> {
    const cutoff = new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000);
    // Drain at most 5,000 rows per run. This remains bounded under load,
    // while preventing a one-time backlog from persisting indefinitely.
    for (let batch = 0; batch < 10; batch += 1) {
      const expired = await this.prisma.mlsRelayEvent.findMany({
        where: { createdAt: { lt: cutoff } },
        orderBy: { createdAt: 'asc' },
        take: 500,
        select: { id: true },
      });
      if (expired.length === 0) return;
      await this.prisma.mlsRelayEvent.deleteMany({
        where: { id: { in: expired.map((event) => event.id) }, createdAt: { lt: cutoff } },
      });
      if (expired.length < 500) return;
    }
  }
}
