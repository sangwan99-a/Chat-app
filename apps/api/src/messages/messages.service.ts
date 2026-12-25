import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { MessageKind, Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { SendMessageDto } from './message.dto';
import { SetMessageReactionDto } from './reaction.dto';

const MAX_MLS_APPLICATION_ENVELOPE_BYTES = 256 * 1024;

@Injectable()
export class MessagesService {
  constructor(private readonly prisma: PrismaService) {}

  private async assertMember(userId: string, conversationId: string) {
    const membership = await this.prisma.membership.findFirst({
      where: { userId, conversationId, leftAt: null },
      select: { id: true, role: true, conversation: { select: { type: true } } },
    });
    if (!membership) throw new ForbiddenException('You are not an active member of this conversation');
    return membership;
  }

  async setPinned(userId: string, conversationId: string, messageId: string, pinned: boolean) {
    const membership = await this.assertMember(userId, conversationId);
    if (membership.conversation.type === 'GROUP' && membership.role !== 'OWNER' && membership.role !== 'ADMIN') {
      throw new ForbiddenException('Only group owners and admins can pin messages');
    }
    const existing = await this.prisma.message.findFirst({
      where: { id: messageId, conversationId, deletedAt: null },
      select: { id: true, pinnedAt: true, pinnedById: true },
    });
    if (!existing) throw new NotFoundException('Message not found');
    if (pinned && existing.pinnedAt) return { pinned: true, messageId, pinnedAt: existing.pinnedAt, pinnedById: existing.pinnedById };
    if (!pinned && !existing.pinnedAt) return { pinned: false, messageId, pinnedAt: null, pinnedById: null };
    const pinnedAt = pinned ? new Date() : null;
    const result = await this.prisma.$transaction(async (tx) => {
      // Revalidate membership and (for groups) manager privileges while
      // holding the membership row against concurrent leave/role changes.
      const activeMembership = await tx.$queryRaw<Array<{ id: string; role: string }>>`SELECT "id", "role" FROM "Membership"
        WHERE "conversationId" = ${conversationId}::uuid AND "userId" = ${userId}::uuid
          AND "leftAt" IS NULL FOR SHARE`;
      if (activeMembership.length === 0) {
        throw new ForbiddenException('You are not an active member of this conversation');
      }
      if (membership.conversation.type === 'GROUP'
        && activeMembership[0].role !== 'OWNER' && activeMembership[0].role !== 'ADMIN') {
        throw new ForbiddenException('Only group owners and admins can pin messages');
      }

      // Serialize pin changes with deletion so a pin cannot be applied to a
      // message after its tombstone transaction has already purged pin state.
      const activeMessage = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Message"
        WHERE "id" = ${messageId}::uuid AND "conversationId" = ${conversationId}::uuid
          AND "deletedAt" IS NULL FOR UPDATE`;
      if (activeMessage.length === 0) throw new NotFoundException('Message not found');

      const changed = await tx.message.updateMany({
        where: { id: messageId, conversationId, deletedAt: null, ...(pinned ? { pinnedAt: null } : { pinnedAt: { not: null } }) },
        data: { pinnedAt, pinnedById: pinned ? userId : null },
      });
      if (changed.count === 1) {
        await tx.outboxEvent.create({ data: {
          eventType: 'message:pinned', aggregateId: conversationId,
          payload: { messageId, conversationId, pinned, pinnedAt, pinnedById: pinned ? userId : null },
        } });
      }
      return changed.count;
    });
    if (result === 0) {
      const latest = await this.prisma.message.findFirst({ where: { id: messageId, conversationId }, select: { pinnedAt: true, pinnedById: true } });
      return { pinned: Boolean(latest?.pinnedAt), messageId, pinnedAt: latest?.pinnedAt ?? null, pinnedById: latest?.pinnedById ?? null };
    }
    return { pinned, messageId, pinnedAt, pinnedById: pinned ? userId : null };
  }

  private async lockMessageWriteAuthorization(
    tx: any,
    userId: string,
    conversationId: string,
    isDirect: boolean,
  ) {
    // Revalidate membership under a shared row lock so leave/removal cannot
    // race a reaction or receipt write after its preflight authorization.
    const active = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Membership"
      WHERE "conversationId" = ${conversationId}::uuid AND "userId" = ${userId}::uuid
        AND "leftAt" IS NULL FOR SHARE`;
    if (active.length === 0) {
      throw new ForbiddenException('You are not an active member of this conversation');
    }
    if (!isDirect) return;

    const peer = await tx.membership.findFirst({
      where: { conversationId, userId: { not: userId }, leftAt: null },
      select: { userId: true },
    });
    if (!peer) return;

    // Match block/send lock ordering: deterministic account locks, then check
    // the block row while the locks are held until this write commits.
    await tx.$queryRaw`SELECT "id" FROM "User"
      WHERE "id" IN (${userId}::uuid, ${peer.userId}::uuid)
      ORDER BY "id" FOR UPDATE`;
    const block = await tx.userBlock.findFirst({
      where: { OR: [
        { blockerId: userId, blockedId: peer.userId },
        { blockerId: peer.userId, blockedId: userId },
      ] },
      select: { id: true },
    });
    if (block) {
      throw new ForbiddenException('Messaging is unavailable because one user has blocked the other.');
    }
  }

  private async assertNotBlockedInDirectConversation(userId: string, conversationId: string) {
    const peer = await this.prisma.membership.findFirst({
      where: { conversationId, userId: { not: userId }, leftAt: null },
      select: { userId: true, conversation: { select: { type: true } } },
    });
    if (!peer || peer.conversation.type !== 'DIRECT') return;
    const block = await this.prisma.userBlock.findFirst({
      where: { OR: [
        { blockerId: userId, blockedId: peer.userId },
        { blockerId: peer.userId, blockedId: userId },
      ] },
      select: { id: true },
    });
    if (block) {
      throw new ForbiddenException('Messaging is unavailable because one user has blocked the other.');
    }
  }

  async send(userId: string, installationId: string, conversationId: string, dto: SendMessageDto) {
    // Buffer.from is permissive: reject malformed/non-canonical Base64 and
    // oversized envelopes before any database lookup or write.
    const ciphertext = Buffer.from(dto.ciphertext, 'base64');
    if (ciphertext.length === 0 || ciphertext.length > MAX_MLS_APPLICATION_ENVELOPE_BYTES ||
        ciphertext.toString('base64') !== dto.ciphertext) {
      throw new BadRequestException('MLS ciphertext must be canonical Base64 and no larger than 256 KiB.');
    }
    if (dto.protocolVersion !== 1) {
      throw new BadRequestException('Unsupported MLS application envelope version.');
    }
    const membership = await this.assertMember(userId, conversationId);
    await this.assertNotBlockedInDirectConversation(userId, conversationId);
    const device = await this.prisma.device.findFirst({
      where: { id: dto.senderDeviceId, userId, installationId, revokedAt: null },
      select: { id: true },
    });
    if (!device) throw new ForbiddenException('An active device linked to this installation is required');

    try {
      const message = await this.prisma.$transaction(async (tx) => {
        // Hold a shared lock on this sender's active membership until the
        // insert commits. A concurrent leave/removal updates this same row and
        // must wait; unrelated members can still send concurrently.
        const activeMembership = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Membership"
          WHERE "conversationId" = ${conversationId}::uuid AND "userId" = ${userId}::uuid
            AND "leftAt" IS NULL FOR SHARE`;
        if (activeMembership.length === 0) {
          throw new ForbiddenException('You are not an active member of this conversation');
        }

        // Device and installation revocation both lock the account row
        // before changing their child rows. Acquire the same account lock first
        // or a send could hold Device while revocation holds User (deadlock).
        const peer = membership.conversation.type === 'DIRECT'
          ? await tx.membership.findFirst({
              where: { conversationId, userId: { not: userId }, leftAt: null },
              select: { userId: true },
            })
          : null;
        if (peer) {
          await tx.$queryRaw`SELECT "id" FROM "User"
            WHERE "id" IN (${userId}::uuid, ${peer.userId}::uuid)
            ORDER BY "id" FOR UPDATE`;
        } else {
          await tx.$queryRaw`SELECT "id" FROM "User"
            WHERE "id" = ${userId}::uuid FOR UPDATE`;
        }

        const activeInstallation = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "ClientInstallation"
          WHERE "id" = ${installationId}::uuid AND "userId" = ${userId}::uuid
            AND "revokedAt" IS NULL FOR SHARE`;
        if (activeInstallation.length === 0) {
          throw new ForbiddenException('An active client installation is required');
        }

        const activeDevice = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Device"
          WHERE "id" = ${device.id}::uuid AND "userId" = ${userId}::uuid
            AND "installationId" = ${installationId}::uuid AND "revokedAt" IS NULL
          FOR SHARE`;
        if (activeDevice.length === 0) {
          throw new ForbiddenException('An active device linked to this installation is required');
        }

        if (peer) {
          const block = await tx.userBlock.findFirst({
            where: { OR: [
              { blockerId: userId, blockedId: peer.userId },
              { blockerId: peer.userId, blockedId: userId },
            ] },
            select: { id: true },
          });
          if (block) {
            throw new ForbiddenException('Messaging is unavailable because one user has blocked the other.');
          }
        }

        const existing = await tx.message.findUnique({
          where: { senderId_clientMessageId: { senderId: userId, clientMessageId: dto.clientMessageId } },
          select: {
            id: true, conversationId: true, createdAt: true, kind: true,
            senderDeviceId: true, protocolVersion: true, ciphertext: true,
          },
        });
        if (existing) {
          const sameRequest = existing.conversationId === conversationId &&
            existing.senderDeviceId === dto.senderDeviceId &&
            existing.kind === dto.kind &&
            existing.protocolVersion === dto.protocolVersion &&
            Buffer.from(existing.ciphertext).equals(ciphertext);
          if (!sameRequest) {
            throw new ConflictException('Client message ID has already been used for different content.');
          }
          return { message: existing, duplicate: true };
        }

        const created = await tx.message.create({
          data: {
            conversationId,
            senderId: userId,
            senderDeviceId: device.id,
            clientMessageId: dto.clientMessageId,
            kind: dto.kind as MessageKind,
            ciphertext,
            protocolVersion: dto.protocolVersion,
          },
          select: { id: true, conversationId: true, senderId: true, senderDeviceId: true, kind: true, protocolVersion: true, createdAt: true },
        });
        await tx.conversation.update({ where: { id: conversationId }, data: { updatedAt: new Date() } });
        await tx.outboxEvent.create({
          data: {
            eventType: 'message:new',
            aggregateId: conversationId,
            payload: { ...created, clientMessageId: dto.clientMessageId, ciphertext: dto.ciphertext },
          },
        });
        return { message: created, duplicate: false };
      });
      return message;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const duplicate = await this.prisma.$transaction(async (tx) => {
          // The competing insert may have committed after our first device
          // check. Re-authorize this recovery under the same locks as a send
          // before returning the winner's stored ciphertext.
          const activeMembership = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Membership"
            WHERE "conversationId" = ${conversationId}::uuid AND "userId" = ${userId}::uuid
              AND "leftAt" IS NULL FOR SHARE`;
          if (activeMembership.length === 0) {
            throw new ForbiddenException('You are not an active member of this conversation');
          }
          // Keep the same account -> installation -> device lock order as
          // the primary send path and the device/installation revocation paths.
          const peer = membership.conversation.type === 'DIRECT'
            ? await tx.membership.findFirst({
                where: { conversationId, userId: { not: userId }, leftAt: null },
                select: { userId: true },
              })
            : null;
          if (peer) {
            await tx.$queryRaw`SELECT "id" FROM "User"
              WHERE "id" IN (${userId}::uuid, ${peer.userId}::uuid)
              ORDER BY "id" FOR UPDATE`;
          } else {
            await tx.$queryRaw`SELECT "id" FROM "User"
              WHERE "id" = ${userId}::uuid FOR UPDATE`;
          }
          const activeInstallation = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "ClientInstallation"
            WHERE "id" = ${installationId}::uuid AND "userId" = ${userId}::uuid
              AND "revokedAt" IS NULL FOR SHARE`;
          if (activeInstallation.length === 0) {
            throw new ForbiddenException('An active client installation is required');
          }
          const activeDevice = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Device"
            WHERE "id" = ${dto.senderDeviceId}::uuid AND "userId" = ${userId}::uuid
              AND "installationId" = ${installationId}::uuid AND "revokedAt" IS NULL
            FOR SHARE`;
          if (activeDevice.length === 0) {
            throw new ForbiddenException('An active device linked to this installation is required');
          }
          if (peer) {
            const block = await tx.userBlock.findFirst({
              where: { OR: [
                { blockerId: userId, blockedId: peer.userId },
                { blockerId: peer.userId, blockedId: userId },
              ] },
              select: { id: true },
            });
            if (block) {
              throw new ForbiddenException('Messaging is unavailable because one user has blocked the other.');
            }
          }
          return tx.message.findUnique({
            where: { senderId_clientMessageId: { senderId: userId, clientMessageId: dto.clientMessageId } },
            select: {
              id: true, conversationId: true, createdAt: true, kind: true,
              senderDeviceId: true, protocolVersion: true, ciphertext: true,
            },
          });
        });
        if (duplicate &&
            duplicate.conversationId === conversationId &&
            duplicate.senderDeviceId === dto.senderDeviceId &&
            duplicate.kind === dto.kind &&
            duplicate.protocolVersion === dto.protocolVersion &&
            Buffer.from(duplicate.ciphertext).equals(ciphertext)) {
          return { message: duplicate, duplicate: true };
        }
        throw new ConflictException('Client message ID has already been used for different content.');
      }
      throw error;
    }
  }

  async deleteMessage(userId: string, conversationId: string, messageId: string) {
    await this.assertMember(userId, conversationId);
    const existing = await this.prisma.message.findFirst({
      where: { id: messageId, conversationId },
      select: { id: true, senderId: true, deletedAt: true },
    });
    if (!existing) throw new NotFoundException('Message not found');
    if (existing.senderId !== userId) throw new ForbiddenException('Only the message sender can delete this message');
    if (existing.deletedAt) return { deleted: true, messageId, deletedAt: existing.deletedAt };

    const deletedAt = new Date();
    const changed = await this.prisma.$transaction(async (tx) => {
      // Serialize deletion with membership departure and all message mutations.
      // The membership lock prevents a user who has just left from deleting;
      // the message lock ensures reactions/pins cannot race the tombstone.
      const activeMembership = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Membership"
        WHERE "conversationId" = ${conversationId}::uuid AND "userId" = ${userId}::uuid
          AND "leftAt" IS NULL FOR SHARE`;
      if (activeMembership.length === 0) {
        throw new ForbiddenException('You are not an active member of this conversation');
      }
      const activeMessage = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Message"
        WHERE "id" = ${messageId}::uuid AND "conversationId" = ${conversationId}::uuid
          AND "senderId" = ${userId}::uuid AND "deletedAt" IS NULL FOR UPDATE`;
      if (activeMessage.length === 0) return 0;

      const result = await tx.message.updateMany({
        where: { id: messageId, conversationId, senderId: userId, deletedAt: null },
        data: { deletedAt, ciphertext: Buffer.alloc(0), pinnedAt: null, pinnedById: null },
      });
      if (result.count === 1) {
        // A deleted message must not retain auxiliary account-level activity.
        // Keep the tombstone itself for history sync, but purge receipts/reactions.
        await tx.messageReceipt.deleteMany({ where: { messageId } });
        await tx.reaction.deleteMany({ where: { messageId } });
        await tx.outboxEvent.create({
          data: {
            eventType: 'message:deleted',
            aggregateId: conversationId,
            payload: { id: messageId, conversationId, senderId: userId, deletedAt },
          },
        });
      }
      return result.count;
    });
    if (changed === 0) {
      const latest = await this.prisma.message.findUnique({
        where: { id: messageId },
        select: { deletedAt: true },
      });
      return { deleted: true, messageId, deletedAt: latest?.deletedAt ?? deletedAt };
    }
    return { deleted: true, messageId, deletedAt };
  }

  async setReaction(userId: string, conversationId: string, messageId: string, dto: SetMessageReactionDto) {
    const membership = await this.assertMember(userId, conversationId);
    await this.assertNotBlockedInDirectConversation(userId, conversationId);
    const message = await this.prisma.message.findFirst({ where: { id: messageId, conversationId, deletedAt: null }, select: { id: true } });
    if (!message) throw new NotFoundException('Message not found');
    return this.prisma.$transaction(async (tx) => {
      await this.lockMessageWriteAuthorization(tx, userId, conversationId, membership.conversation.type === 'DIRECT');
      // Serialize reaction writes with deletion. If deletion won the row lock,
      // this predicate returns no row and no reaction can be recreated.
      const activeMessage = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Message"
        WHERE "id" = ${messageId}::uuid AND "conversationId" = ${conversationId}::uuid
          AND "deletedAt" IS NULL FOR UPDATE`;
      if (activeMessage.length === 0) throw new NotFoundException('Message not found');
      const reaction = await tx.reaction.upsert({
        where: { messageId_userId: { messageId, userId } },
        create: { messageId, userId, emoji: dto.emoji },
        update: { emoji: dto.emoji },
        select: { id: true, messageId: true, userId: true, emoji: true, createdAt: true },
      });
      await tx.outboxEvent.create({ data: { eventType: 'message:reaction', aggregateId: conversationId, payload: { ...reaction, conversationId, action: 'added' } } });
      return { reaction };
    });
  }
  async removeReaction(userId: string, conversationId: string, messageId: string) {
    const membership = await this.assertMember(userId, conversationId);
    await this.assertNotBlockedInDirectConversation(userId, conversationId);
    const message = await this.prisma.message.findFirst({ where: { id: messageId, conversationId, deletedAt: null }, select: { id: true } });
    if (!message) throw new NotFoundException('Message not found');
    return this.prisma.$transaction(async (tx) => {
      await this.lockMessageWriteAuthorization(tx, userId, conversationId, membership.conversation.type === 'DIRECT');
      const activeMessage = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Message"
        WHERE "id" = ${messageId}::uuid AND "conversationId" = ${conversationId}::uuid
          AND "deletedAt" IS NULL FOR UPDATE`;
      if (activeMessage.length === 0) throw new NotFoundException('Message not found');
      const result = await tx.reaction.deleteMany({ where: { messageId, userId } });
      if (result.count === 1) await tx.outboxEvent.create({ data: { eventType: 'message:reaction', aggregateId: conversationId, payload: { messageId, conversationId, userId, action: 'removed' } } });
      return { removed: result.count === 1 };
    });
  }
  async recordReceipt(userId: string, conversationId: string, messageId: string, status: 'delivered' | 'read') {
    const membership = await this.assertMember(userId, conversationId);
    await this.assertNotBlockedInDirectConversation(userId, conversationId);
    const message = await this.prisma.message.findFirst({
      where: { id: messageId, conversationId, deletedAt: null },
      select: { id: true, senderId: true },
    });
    if (!message) throw new NotFoundException('Message not found');
    if (message.senderId === userId) throw new BadRequestException('You cannot receipt your own message');

    const privacy = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { readReceiptsEnabled: true },
    });
    const maySendReadReceipt = privacy?.readReceiptsEnabled !== false;

    const now = new Date();
    const receipt = await this.prisma.$transaction(async (tx) => {
      await this.lockMessageWriteAuthorization(tx, userId, conversationId, membership.conversation.type === 'DIRECT');
      // Lock the live message row before receipt upsert. This prevents a
      // receipt racing after deletion has purged all existing receipt rows.
      const activeMessage = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Message"
        WHERE "id" = ${messageId}::uuid AND "conversationId" = ${conversationId}::uuid
          AND "deletedAt" IS NULL FOR UPDATE`;
      if (activeMessage.length === 0) throw new NotFoundException('Message not found');
      const previous = await tx.messageReceipt.findUnique({
        where: { messageId_userId: { messageId, userId } },
        select: { deliveredAt: true, readAt: true },
      });
      const deliveredAt = previous?.deliveredAt ?? now;
      const readAt = status === 'read' && maySendReadReceipt ? (previous?.readAt ?? now) : previous?.readAt;
      const saved = await tx.messageReceipt.upsert({
        where: { messageId_userId: { messageId, userId } },
        create: {
          messageId,
          userId,
          deliveredAt,
          ...(readAt ? { readAt } : {}),
        },
        update: {
          deliveredAt,
          ...(readAt ? { readAt } : {}),
        },
        select: { messageId: true, userId: true, deliveredAt: true, readAt: true },
      });
      await tx.outboxEvent.create({
        data: { eventType: 'message:receipt', aggregateId: conversationId, payload: saved },
      });
      return saved;
    });
    return { receipt };
  }

  async listPinned(userId: string, conversationId: string) {
    await this.assertMember(userId, conversationId);
    const messages = await this.prisma.message.findMany({
      where: { conversationId, pinnedAt: { not: null }, deletedAt: null },
      take: 100,
      orderBy: [{ pinnedAt: 'desc' }, { createdAt: 'desc' }],
      select: { id: true, senderId: true, senderDeviceId: true, kind: true, protocolVersion: true, createdAt: true, pinnedAt: true, pinnedById: true },
    });
    return { messages };
  }

  async list(userId: string, conversationId: string, before?: string) {
    await this.assertMember(userId, conversationId);
    let cursor: { id: string; createdAt: Date } | undefined;
    if (before) {
      const exists = await this.prisma.message.findFirst({
        where: { id: before, conversationId },
        select: { id: true, createdAt: true },
      });
      if (!exists) throw new NotFoundException('Message cursor not found');
      cursor = { id: exists.id, createdAt: exists.createdAt };
    }
    const messages = await this.prisma.message.findMany({
      where: {
        conversationId,
        ...(cursor ? {
          OR: [
            { createdAt: { lt: cursor.createdAt } },
            { createdAt: cursor.createdAt, id: { lt: cursor.id } },
          ],
        } : {}),
      },
      take: 51,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        senderId: true,
        senderDeviceId: true,
        clientMessageId: true,
        kind: true,
        ciphertext: true,
        protocolVersion: true,
        createdAt: true,
        editedAt: true,
        deletedAt: true,
        pinnedAt: true,
        pinnedById: true,
        receipts: {
          select: { userId: true, deliveredAt: true, readAt: true },
        },
        reactions: {
          select: { id: true, userId: true, emoji: true, createdAt: true },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    const hasMore = messages.length > 50;
    const page = hasMore ? messages.slice(0, 50) : messages;
    return {
      messages: page.map((message) => ({
        ...message,
        // Tombstones are metadata-only, even if legacy or inconsistent rows still
        // contain auxiliary data. Never serialize deleted content or activity.
        ciphertext: message.deletedAt ? '' : Buffer.from(message.ciphertext).toString('base64'),
        receipts: message.deletedAt ? [] : message.receipts,
        reactions: message.deletedAt ? [] : message.reactions,
        pinnedAt: message.deletedAt ? null : message.pinnedAt,
        pinnedById: message.deletedAt ? null : message.pinnedById,
      })),
      nextCursor: hasMore ? page[page.length - 1].id : null,
    };
  }
}
