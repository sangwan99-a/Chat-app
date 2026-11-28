import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { LoginDto, RegisterDto } from './auth.dto';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async register(dto: RegisterDto) {
    const passwordHash = await argon2.hash(dto.password, {
      type: argon2.argon2id,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });

    try {
      const user = await this.prisma.user.create({
        data: {
          username: dto.username.toLowerCase(),
          displayName: dto.displayName,
          email: dto.email?.toLowerCase(),
          passwordHash,
        },
        select: { id: true, username: true, displayName: true, createdAt: true },
      });
      return { user, ...(await this.issueAccessToken(user.id, user.username)) };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Username or email is already in use');
      }
      throw error;
    }
  }

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, username: true, displayName: true, email: true, avatarKey: true, createdAt: true },
    });
    if (!user) throw new UnauthorizedException('Account no longer exists');
    return { user };
  }

  async login(dto: LoginDto) {
    const identifier = dto.identifier.toLowerCase();
    const user = await this.prisma.user.findFirst({
      where: { OR: [{ username: identifier }, { email: identifier }] },
    });

    if (!user?.passwordHash || !(await argon2.verify(user.passwordHash, dto.password))) {
      throw new UnauthorizedException('Invalid credentials');
    }

    return {
      user: { id: user.id, username: user.username, displayName: user.displayName },
      ...(await this.issueAccessToken(user.id, user.username)),
    };
  }

  private async issueAccessToken(userId: string, username: string) {
    const secret = this.config.get<string>('JWT_ACCESS_SECRET');
    if (!secret || secret.length < 32) {
      throw new Error('JWT_ACCESS_SECRET must be configured with at least 32 characters');
    }
    const accessToken = await this.jwt.signAsync(
      { sub: userId, username, typ: 'access' },
      { secret, expiresIn: '15m', issuer: 'chat-api', audience: 'chat-clients' },
    );
    return { accessToken, tokenType: 'Bearer', expiresIn: 900 };
  }
}
