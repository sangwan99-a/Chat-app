import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { JwtAuthGuard } from './jwt-auth.guard';

describe('JwtAuthGuard', () => {
  const secret = 'a'.repeat(48);
  let jwt: jest.Mocked<Pick<JwtService, 'verifyAsync'>>;
  let config: jest.Mocked<Pick<ConfigService, 'get'>>;
  let guard: JwtAuthGuard;
  let prisma: { refreshSession: { findFirst: jest.Mock } };

  const contextFor = (authorization?: string) => {
    const request: { headers: { authorization?: string }; user?: unknown } = {
      headers: { authorization },
    };
    const context = {
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    return { context, request };
  };

  beforeEach(() => {
    jwt = { verifyAsync: jest.fn() } as unknown as typeof jwt;
    config = { get: jest.fn().mockReturnValue(secret) } as unknown as typeof config;
    prisma = { refreshSession: { findFirst: jest.fn().mockResolvedValue({ id: 'session-1' }) } };
    guard = new JwtAuthGuard(jwt as unknown as JwtService, config as unknown as ConfigService, prisma as never);
  });

  it('rejects requests without a bearer token', async () => {
    const { context } = contextFor();
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(jwt.verifyAsync).not.toHaveBeenCalled();
  });

  it('validates token claims and attaches the authenticated identity', async () => {
    jwt.verifyAsync.mockResolvedValue({ sub: 'user-123', username: 'chat_user', typ: 'access', sid: 'family-1', did: 'installation-1' } as never);
    const { context, request } = contextFor('Bearer signed-token');

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(jwt.verifyAsync).toHaveBeenCalledWith('signed-token', {
      secret,
      issuer: 'chat-api',
      audience: 'chat-clients',
    });
    expect(prisma.refreshSession.findFirst).toHaveBeenCalledWith({
      where: { familyId: 'family-1', userId: 'user-123', installationId: 'installation-1', revokedAt: null, expiresAt: { gt: expect.any(Date) }, installation: { is: { revokedAt: null } } },
      select: { id: true },
    });
    expect(request.user).toEqual({ id: 'user-123', username: 'chat_user', installationId: 'installation-1' });
  });

  it('rejects tokens whose refresh-session family has been revoked', async () => {
    jwt.verifyAsync.mockResolvedValue({ sub: 'user-123', username: 'chat_user', typ: 'access', sid: 'family-1', did: 'installation-1' } as never);
    prisma.refreshSession.findFirst.mockResolvedValue(null);
    const { context } = contextFor('Bearer signed-token');

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects tokens with the wrong token type', async () => {
    jwt.verifyAsync.mockResolvedValue({ sub: 'user-123', username: 'chat_user', typ: 'refresh', sid: 'family-1', did: 'installation-1' } as never);
    const { context } = contextFor('Bearer signed-token');
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
