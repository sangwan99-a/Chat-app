import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
  ServiceUnavailableException,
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
    // Parse the complete header, not just its first two whitespace-separated
    // fields. Accept the RFC case-insensitive scheme but reject extra tokens.
    const authorization = request.headers.authorization ?? '';
    const bearerMatch = /^Bearer ([^\s]+)$/i.exec(authorization);
    const token = bearerMatch?.[1];
    if (!token) {
      throw new UnauthorizedException('A bearer access token is required');
    }

    const secret = this.config.get<string>('JWT_ACCESS_SECRET');
    if (!secret || secret.length < 32) {
      throw new UnauthorizedException('Authentication is not configured');
    }

    let payload: AccessTokenPayload;
    try {
      payload = await this.jwt.verifyAsync<AccessTokenPayload>(token, {
        secret,
        issuer: 'chat-api',
        audience: 'chat-clients',
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }

    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (
      payload.typ !== 'access' ||
      !payload.sub || !uuidPattern.test(payload.sub) ||
      !payload.sid || !uuidPattern.test(payload.sid) ||
      !payload.did || !uuidPattern.test(payload.did) ||
      !payload.username || !/^[a-z0-9_]{3,32}$/.test(payload.username)
    ) {
      throw new UnauthorizedException('Invalid access token');
    }

    let activeFamily: { id: string } | null;
    try {
      activeFamily = await this.prisma.refreshSession.findFirst({
        where: {
          familyId: payload.sid,
          userId: payload.sub,
          installationId: payload.did,
          revokedAt: null,
          expiresAt: { gt: new Date() },
          installation: { is: { revokedAt: null } },
        },
        select: { id: true },
      });
    } catch {
      // A database outage is not an invalid credential. Returning 401 here
      // would make clients attempt refresh or discard a valid local session.
      throw new ServiceUnavailableException('Authentication session service is temporarily unavailable');
    }
    if (!activeFamily) throw new UnauthorizedException('Session has been revoked');

    request.user = { id: payload.sub, username: payload.username, installationId: payload.did };
    return true;
  }
}
