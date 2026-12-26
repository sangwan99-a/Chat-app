import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService, private readonly realtime: RealtimeGateway) {}

  async exportMyData(userId: string) {
    // Use one repeatable-read snapshot for account, membership windows, and
    // content. Otherwise a concurrent leave can commit between the membership
    // query and message query, producing an export that crosses the leave time.
    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: {
          id: true, username: true, displayName: true, email: true, phone: true,
          avatarKey: true, readReceiptsEnabled: true, showOnlineStatus: true,
          createdAt: true, updatedAt: true,
        },
      });
      if (!user) throw new NotFoundException('Account not found.');

      const memberships = await tx.membership.findMany({
        where: { userId },
        orderBy: { joinedAt: 'asc' },
        select: {
          id: true, conversationId: true, role: true, joinedAt: true, leftAt: true,
          archivedAt: true, mutedUntil: true, pinnedAt: true,
          conversation: { select: { id: true, type: true, title: true, createdAt: true, updatedAt: true } },
        },
      });
      const membershipWindows = memberships.map((membership: any) => ({
        conversationId: membership.conversationId,
        createdAt: {
          gte: membership.joinedAt,
          ...(membership.leftAt ? { lt: membership.leftAt } : {}),
        },
      }));

      const [messages, blocks, installations, devices, attachments] = await Promise.all([
        tx.message.findMany({
          where: { OR: membershipWindows },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 10001,
          select: {
            id: true, conversationId: true, senderId: true, clientMessageId: true,
            kind: true, ciphertext: true, content: true, protocolVersion: true,
            createdAt: true, editedAt: true, deletedAt: true, pinnedAt: true,
            pinnedById: true,
            receipts: { select: { userId: true, deliveredAt: true, readAt: true } },
            reactions: { select: { userId: true, emoji: true, createdAt: true } },
          },
        }),
        tx.userBlock.findMany({
          where: { OR: [{ blockerId: userId }, { blockedId: userId }] },
          orderBy: { createdAt: 'asc' },
          select: { blockerId: true, blockedId: true, createdAt: true },
        }),
        tx.clientInstallation.findMany({
          where: { userId },
          orderBy: { createdAt: 'asc' },
          select: { id: true, label: true, lastSeenAt: true, revokedAt: true, createdAt: true },
        }),
        tx.device.findMany({
          where: { userId },
          orderBy: { createdAt: 'asc' },
          select: {
            id: true, installationId: true, deviceLabel: true, identityKey: true,
            signedPreKey: true, signedPreKeyId: true, signedPreKeySignature: true,
            revokedAt: true, createdAt: true,
            oneTimePreKeys: { select: { keyId: true, publicKey: true, consumedAt: true, createdAt: true } },
          },
        }),
        tx.attachment.findMany({
          where: {
            AND: [
              { OR: membershipWindows },
              { OR: [{ state: 'READY' }, { state: 'PENDING', expiresAt: { gt: new Date() } }] },
            ],
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 10001,
          select: {
            id: true, conversationId: true, uploaderId: true, sizeBytes: true,
            state: true, expiresAt: true, readyAt: true, createdAt: true,
          },
        }),
      ]);

      const truncated = messages.length > 10000;
      const attachmentsTruncated = attachments.length > 10000;
      const exportedAttachments = attachments.slice(0, 10000).reverse().map((attachment: any) => ({
        ...attachment, sizeBytes: Number(attachment.sizeBytes),
      }));
      const exportedMessages = messages.slice(0, 10000).reverse().map((message: any) => {
        const { ciphertext, ...metadata } = message;
        return {
          ...metadata,
          content: message.deletedAt ? '' : message.content ?? null,
          ...(!message.deletedAt && message.content == null && Buffer.from(ciphertext).length > 0
            ? { legacyPayloadBase64: Buffer.from(ciphertext).toString('base64') }
            : {}),
        };
      });
      return {
        exportedAt: new Date().toISOString(),
        formatVersion: 3,
        limits: {
          messagesIncluded: exportedMessages.length, messageLimit: 10000,
          messagesTruncated: truncated, attachmentsIncluded: exportedAttachments.length,
          attachmentLimit: 10000, attachmentsTruncated,
        },
        account: user, memberships, messages: exportedMessages,
        attachments: exportedAttachments, blocks, installations, publicKeyDevices: devices,
        exclusions: [
          'Password hashes, access tokens, refresh-token digests and server secrets are never exported.',
          'Private identity keys and local E2EE session material are stored only on client devices and are not available to the server export.',
          'Current MVP message content is server-readable and included in the export. Non-deleted older encrypted payloads, if present, are included as opaque legacy bytes; deleted-message payload bytes are excluded.',
        ],
      };
    }, {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      maxWait: 5_000,
      timeout: 15_000,
    });
  }

  async updateProfile(userId: string, rawDisplayName: string) {
    const displayName = rawDisplayName.trim();
    if (displayName.length < 1 || displayName.length > 80) throw new BadRequestException('Display name must contain 1 to 80 characters.');
    const user = await this.prisma.user.update({ where: { id: userId }, data: { displayName }, select: { id: true, username: true, displayName: true, avatarKey: true } });
    return { user };
  }

  async updatePrivacySettings(userId: string, readReceiptsEnabled: boolean, showOnlineStatus?: boolean) {
    const user = await this.prisma.user.update({
      where: { id: userId },
      data: { readReceiptsEnabled, ...(showOnlineStatus === undefined ? {} : { showOnlineStatus }) },
      select: { id: true, readReceiptsEnabled: true, showOnlineStatus: true },
    });
    if (showOnlineStatus !== undefined) await this.realtime.refreshUserPresence(userId);
    return { settings: { readReceiptsEnabled: user.readReceiptsEnabled, showOnlineStatus: user.showOnlineStatus } };
  }

  private normalizeUsername(rawUsername: unknown): string {
    if (typeof rawUsername !== 'string') {
      throw new BadRequestException('Username must contain 3 to 32 letters, numbers, or underscores.');
    }
    const username = rawUsername.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,32}$/.test(username)) {
      throw new BadRequestException('Username must contain 3 to 32 letters, numbers, or underscores.');
    }
    return username;
  }

  async block(currentUserId: string, rawUsername: string) {
    const username = this.normalizeUsername(rawUsername);
    const target = await this.prisma.user.findUnique({ where: { username }, select: { id: true, username: true } });
    if (!target) throw new BadRequestException('User not found.');
    if (target.id === currentUserId) throw new BadRequestException('You cannot block yourself.');
    await this.prisma.$transaction(async (tx) => {
      // Share the deterministic account-row lock order used by direct sends.
      // This makes block creation and send authorization linearizable.
      await tx.$queryRaw`SELECT "id" FROM "User"
        WHERE "id" IN (${currentUserId}::uuid, ${target.id}::uuid)
        ORDER BY "id" FOR UPDATE`;
      await tx.userBlock.upsert({
        where: { blockerId_blockedId: { blockerId: currentUserId, blockedId: target.id } },
        create: { blockerId: currentUserId, blockedId: target.id },
        update: {},
      });
    });
    // Refresh the target's presence after the block is committed so an
    // already-connected direct conversation immediately clears stale status.
    await this.realtime.refreshUserPresence(target.id);
    return { blocked: true, user: target };
  }

  async unblock(currentUserId: string, rawUsername: string) {
    const username = this.normalizeUsername(rawUsername);
    const target = await this.prisma.user.findUnique({ where: { username }, select: { id: true, username: true } });
    if (!target) throw new BadRequestException('User not found.');
    const result = await this.prisma.$transaction(async (tx) => {
      // Use the same deterministic account locks as block creation and direct
      // message authorization. This makes unblock linearizable with sends:
      // a send sees either the committed block or the committed removal.
      await tx.$queryRaw`SELECT "id" FROM "User"
        WHERE "id" IN (${currentUserId}::uuid, ${target.id}::uuid)
        ORDER BY "id" FOR UPDATE`;
      return tx.userBlock.deleteMany({
        where: { blockerId: currentUserId, blockedId: target.id },
      });
    });
    if (result.count > 0) await this.realtime.refreshUserPresence(target.id);
    return { unblocked: result.count > 0, username };
  }

  async listBlocked(currentUserId: string) {
    const blocks = await this.prisma.userBlock.findMany({
      where: { blockerId: currentUserId }, orderBy: { createdAt: 'desc' },
      select: { createdAt: true, blocked: { select: { id: true, username: true, displayName: true, avatarKey: true } } },
    });
    return { users: blocks.map((item: any) => ({ ...item.blocked, blockedAt: item.createdAt })) };
  }

  async search(currentUserId: string, rawQuery: string) {
    if (typeof rawQuery !== 'string') {
      throw new BadRequestException('Search query must contain at most 32 characters.');
    }
    const query = rawQuery.trim();
    if (query.length < 3) return { users: [] };
    if (query.length > 32) {
      throw new BadRequestException('Search query must contain at most 32 characters.');
    }

    const users = await this.prisma.user.findMany({
      where: {
        id: { not: currentUserId },
        blocksMade: { none: { blockedId: currentUserId } },
        blocksReceived: { none: { blockerId: currentUserId } },
        OR: [
          { username: { startsWith: query.toLowerCase() } },
          { displayName: { contains: query, mode: 'insensitive' } },
        ],
      },
      orderBy: [{ username: 'asc' }],
      take: 20,
      select: {
        id: true,
        username: true,
        displayName: true,
        avatarKey: true,
      },
    });

    return { users };
  }
}
