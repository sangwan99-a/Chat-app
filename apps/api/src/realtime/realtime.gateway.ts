import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { isUUID } from 'class-validator';
import type { Server, Socket } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { RedisService } from '../redis/redis.service';
import { PrismaService } from '../database/prisma.service';

type AccessPayload = { sub?: string; username?: string; typ?: string };

@WebSocketGateway({
  namespace: '/realtime',
  cors: {
    origin: (process.env.CORS_ORIGINS ?? 'http://localhost:5173,http://localhost:3000')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    credentials: true,
  },
})
export class RealtimeGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  private server!: Server;

  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  afterInit(server: Server) {
    server.adapter(createAdapter(this.redis.pubClient, this.redis.subClient));
  }

  async handleConnection(client: Socket) {
    const authorization = client.handshake.headers.authorization;
    const headerToken = typeof authorization === 'string' ? authorization.replace(/^Bearer\s+/i, '') : undefined;
    const authToken = typeof client.handshake.auth?.token === 'string' ? client.handshake.auth.token : undefined;
    const token = authToken ?? headerToken;
    const secret = this.config.get<string>('JWT_ACCESS_SECRET');
    if (!token || !secret || secret.length < 32) { client.disconnect(true); return; }

    try {
      const payload = await this.jwt.verifyAsync<AccessPayload>(token, {
        secret,
        issuer: 'chat-api',
        audience: 'chat-clients',
      });
      if (payload.typ !== 'access' || !payload.sub || !payload.username) { client.disconnect(true); return; }
      client.data.userId = payload.sub;
      client.data.username = payload.username;
    } catch {
      client.disconnect(true);
    }
  }

  handleDisconnect(_client: Socket) {}

  @SubscribeMessage('conversation:join')
  async joinConversation(@ConnectedSocket() client: Socket, @MessageBody() body: { conversationId?: string }) {
    const userId = client.data.userId as string | undefined;
    const conversationId = body?.conversationId;
    if (!userId || !conversationId || !isUUID(conversationId)) return { ok: false, error: 'Invalid conversation' };
    const membership = await this.prisma.membership.findFirst({
      where: { userId, conversationId, leftAt: null },
      select: { id: true },
    });
    if (!membership) return { ok: false, error: 'Not a conversation member' };
    await client.join(this.room(conversationId));
    return { ok: true, conversationId };
  }

  @SubscribeMessage('conversation:leave')
  async leaveConversation(@ConnectedSocket() client: Socket, @MessageBody() body: { conversationId?: string }) {
    const conversationId = body?.conversationId;
    if (!conversationId || !isUUID(conversationId)) return { ok: false };
    await client.leave(this.room(conversationId));
    return { ok: true, conversationId };
  }

  publishMessage(conversationId: string, message: Record<string, unknown>): boolean {
    if (!this.server) return false;
    this.server.to(this.room(conversationId)).emit('message:new', message);
    return true;
  }

  publishReceipt(conversationId: string, receipt: Record<string, unknown>): boolean {
    if (!this.server) return false;
    this.server.to(this.room(conversationId)).emit('message:receipt', receipt);
    return true;
  }

  private room(conversationId: string) {
    return `conversation:${conversationId}`;
  }
}
