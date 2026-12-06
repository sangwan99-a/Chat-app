import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService, private readonly realtime: RealtimeGateway) {}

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

  async block(currentUserId: string, rawUsername: string) {
    const username = rawUsername.trim().toLowerCase();
    const target = await this.prisma.user.findUnique({ where: { username }, select: { id: true, username: true } });
    if (!target) throw new BadRequestException('User not found.');
    if (target.id === currentUserId) throw new BadRequestException('You cannot block yourself.');
    await this.prisma.userBlock.upsert({
      where: { blockerId_blockedId: { blockerId: currentUserId, blockedId: target.id } },
      create: { blockerId: currentUserId, blockedId: target.id },
      update: {},
    });
    return { blocked: true, user: target };
  }

  async unblock(currentUserId: string, rawUsername: string) {
    const username = rawUsername.trim().toLowerCase();
    const target = await this.prisma.user.findUnique({ where: { username }, select: { id: true, username: true } });
    if (!target) throw new BadRequestException('User not found.');
    const result = await this.prisma.userBlock.deleteMany({ where: { blockerId: currentUserId, blockedId: target.id } });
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
    const query = rawQuery.trim();
    if (query.length < 3) return { users: [] };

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
