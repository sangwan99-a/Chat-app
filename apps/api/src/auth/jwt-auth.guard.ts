import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { PrismaService } from '../database/prisma.service';

export interface AuthenticatedUser {
  id: string;
  username: string;
  installationId: string;
}

type AccessTokenPayload = {
  sub?: string;
  username?: string;
  typ?: string;
  sid?: string;
  did?: string;
};

type AuthenticatedRequest = Request & { user: AuthenticatedUser };

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const [scheme, token] = request.headers.authorization?.split(' ') ?? [];
    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException('A bearer access token is required');
    }

    const secret = this.config.get<string>('JWT_ACCESS_SECRET');
    if (!secret || secret.length < 32) {
      throw new UnauthorizedException('Authentication is not configured');
    }

    try {
      const payload = await this.jwt.verifyAsync<AccessTokenPayload>(token, {
        secret,
        issuer: 'chat-api',
        audience: 'chat-clients',
      });
      if (payload.typ !== 'access' || !payload.sub || !payload.username || !payload.sid || !payload.did) {
        throw new UnauthorizedException('Invalid access token');
      }
      const activeFamily = await this.prisma.refreshSession.findFirst({
        where: { familyId: payload.sid, userId: payload.sub, installationId: payload.did, revokedAt: null, expiresAt: { gt: new Date() }, installation: { is: { revokedAt: null } } },
        select: { id: true },
      });
      if (!activeFamily) throw new UnauthorizedException('Session has been revoked');
      request.user = { id: payload.sub, username: payload.username, installationId: payload.did };
      return true;
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }
  }
}
