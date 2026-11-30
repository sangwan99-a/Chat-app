import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Socket } from 'socket.io';
import { PrismaService } from '../database/prisma.service';
import { RealtimeGateway } from './realtime.gateway';

describe('RealtimeGateway', () => {
  const userId = 'user-1';
  const conversationId = '550e8400-e29b-41d4-a716-446655440000';
  let jwt: { verifyAsync: jest.Mock };
  let config: { get: jest.Mock };
  let prisma: { membership: { findFirst: jest.Mock } };
  let gateway: RealtimeGateway;

  const socket = () => ({
    handshake: { headers: {}, auth: {} },
    data: {} as Record<string, unknown>,
    disconnect: jest.fn(),
    join: jest.fn().mockResolvedValue(undefined),
    leave: jest.fn().mockResolvedValue(undefined),
  }) as unknown as Socket & {
    data: Record<string, unknown>;
    disconnect: jest.Mock;
    join: jest.Mock;
    leave: jest.Mock;
  };

  beforeEach(() => {
    jwt = { verifyAsync: jest.fn() };
    config = { get: jest.fn().mockReturnValue('a'.repeat(32)) };
    prisma = { membership: { findFirst: jest.fn().mockResolvedValue({ id: 'membership-1' }) } };
    gateway = new RealtimeGateway(
      jwt as unknown as JwtService,
      config as unknown as ConfigService,
      prisma as unknown as PrismaService,
    );
  });

  describe('handleConnection', () => {
    it('disconnects when no token is supplied', async () => {
      const client = socket();
      await gateway.handleConnection(client);
      expect(client.disconnect).toHaveBeenCalledWith(true);
      expect(jwt.verifyAsync).not.toHaveBeenCalled();
    });

    it('disconnects when the configured JWT secret is too short', async () => {
      config.get.mockReturnValue('short');
      const client = socket();
      client.handshake.auth = { token: 'token' };
      await gateway.handleConnection(client);
      expect(client.disconnect).toHaveBeenCalledWith(true);
    });

    it('accepts an access token and attaches its user identity', async () => {
      jwt.verifyAsync.mockResolvedValue({ sub: userId, username: 'alice', typ: 'access' });
      const client = socket();
      client.handshake.auth = { token: 'valid-token' };
      await gateway.handleConnection(client);
      expect(jwt.verifyAsync).toHaveBeenCalledWith('valid-token', {
        secret: 'a'.repeat(32),
        issuer: 'chat-api',
        audience: 'chat-clients',
      });
      expect(client.data).toMatchObject({ userId, username: 'alice' });
      expect(client.disconnect).not.toHaveBeenCalled();
    });

    it('rejects non-access tokens', async () => {
      jwt.verifyAsync.mockResolvedValue({ sub: userId, username: 'alice', typ: 'refresh' });
      const client = socket();
      client.handshake.auth = { token: 'refresh-token' };
      await gateway.handleConnection(client);
      expect(client.disconnect).toHaveBeenCalledWith(true);
    });

    it('accepts a bearer authorization header', async () => {
      jwt.verifyAsync.mockResolvedValue({ sub: userId, username: 'alice', typ: 'access' });
      const client = socket();
      client.handshake.headers.authorization = 'Bearer header-token';
      await gateway.handleConnection(client);
      expect(jwt.verifyAsync).toHaveBeenCalledWith('header-token', expect.any(Object));
    });
  });

  describe('conversation rooms', () => {
    it('rejects invalid conversation identifiers', async () => {
      const client = socket();
      client.data.userId = userId;
      await expect(gateway.joinConversation(client, { conversationId: 'not-a-uuid' }))
        .resolves.toEqual({ ok: false, error: 'Invalid conversation' });
      expect(prisma.membership.findFirst).not.toHaveBeenCalled();
    });

    it('does not join a room for a non-member', async () => {
      prisma.membership.findFirst.mockResolvedValue(null);
      const client = socket();
      client.data.userId = userId;
      await expect(gateway.joinConversation(client, { conversationId }))
        .resolves.toEqual({ ok: false, error: 'Not a conversation member' });
      expect(client.join).not.toHaveBeenCalled();
    });

    it('joins only after confirming active membership', async () => {
      const client = socket();
      client.data.userId = userId;
      await expect(gateway.joinConversation(client, { conversationId }))
        .resolves.toEqual({ ok: true, conversationId });
      expect(prisma.membership.findFirst).toHaveBeenCalledWith({
        where: { userId, conversationId, leftAt: null },
        select: { id: true },
      });
      expect(client.join).toHaveBeenCalledWith(`conversation:${conversationId}`);
    });

    it('leaves a valid conversation room', async () => {
      const client = socket();
      await expect(gateway.leaveConversation(client, { conversationId }))
        .resolves.toEqual({ ok: true, conversationId });
      expect(client.leave).toHaveBeenCalledWith(`conversation:${conversationId}`);
    });
  });
});
