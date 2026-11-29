import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConversationType, MemberRole } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { CreateConversationDto } from './conversation.dto';

@Injectable()
export class ConversationsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, dto: CreateConversationDto) {
    const usernames = [...new Set(dto.participantUsernames.map((name) => name.toLowerCase()))];
    if (usernames.length !== dto.participantUsernames.length) {
      throw new BadRequestException('Participant usernames must be unique');
    }
    const users = await this.prisma.user.findMany({
      where: { username: { in: usernames } },
      select: { id: true, username: true },
    });
    if (users.length !== usernames.length) throw new NotFoundException('One or more participants were not found');
    if (users.some((user) => user.id === userId)) throw new BadRequestException('Do not include yourself as a participant');
    if (dto.type === ConversationType.DIRECT && users.length !== 1) {
      throw new BadRequestException('A direct conversation must have exactly one other participant');
    }
    if (dto.type === ConversationType.GROUP && users.length < 1) {
      throw new BadRequestException('A group must have at least one other participant');
    }

    if (dto.type === ConversationType.DIRECT) {
      const existing = await this.prisma.conversation.findFirst({
        where: {
          type: ConversationType.DIRECT,
          AND: [
            { memberships: { some: { userId, leftAt: null } } },
            { memberships: { some: { userId: users[0].id, leftAt: null } } },
          ],
        },
        select: { id: true, type: true, createdAt: true },
      });
      if (existing) return { conversation: existing, created: false };
    }

    const conversation = await this.prisma.conversation.create({
      data: {
        type: dto.type,
        title: dto.type === ConversationType.GROUP ? dto.title : null,
        memberships: {
          create: [
            { userId, role: MemberRole.OWNER },
            ...users.map((user) => ({ userId: user.id, role: MemberRole.MEMBER })),
          ],
        },
      },
      select: { id: true, type: true, title: true, createdAt: true },
    });
    return { conversation, created: true };
  }

  async listMine(userId: string) {
    const conversations = await this.prisma.conversation.findMany({
      where: { memberships: { some: { userId, leftAt: null } } },
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        type: true,
        title: true,
        createdAt: true,
        updatedAt: true,
        memberships: {
          where: { leftAt: null, userId: { not: userId } },
          select: { role: true, user: { select: { id: true, username: true, displayName: true, avatarKey: true } } },
        },
        messages: {
          take: 1,
          orderBy: { createdAt: 'desc' },
          select: { id: true, kind: true, senderId: true, createdAt: true },
        },
      },
    });
    return { conversations };
  }
}
