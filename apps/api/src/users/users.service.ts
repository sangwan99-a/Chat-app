import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async search(currentUserId: string, rawQuery: string) {
    const query = rawQuery.trim();
    if (query.length < 3) return { users: [] };

    const users = await this.prisma.user.findMany({
      where: {
        id: { not: currentUserId },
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
