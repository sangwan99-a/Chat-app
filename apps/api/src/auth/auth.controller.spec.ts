import { ServiceUnavailableException, TooManyRequestsException } from '@nestjs/common';
import type { Request } from 'express';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { RedisService } from '../redis/redis.service';

describe('AuthController login abuse protection', () => {
  const auth = { login: jest.fn() };
  const redis = { allowAuthLogin: jest.fn() };
  let controller: AuthController;

  const request = (ip = '203.0.113.10') => ({
    ip,
    socket: { remoteAddress: '203.0.113.11' },
  }) as unknown as Request;

  beforeEach(() => {
    jest.clearAllMocks();
    redis.allowAuthLogin.mockResolvedValue(true);
    auth.login.mockResolvedValue({ accessToken: 'access-token' });
    controller = new AuthController(auth as unknown as AuthService, redis as unknown as RedisService);
  });

  it('checks the shared identifier/IP limiter before authenticating', async () => {
    const dto = { identifier: 'Chat_User', password: 'password', installationId: 'installation' };
    await expect(controller.login(dto as never, request())).resolves.toEqual({ accessToken: 'access-token' });
    expect(redis.allowAuthLogin).toHaveBeenCalledWith('Chat_User', '203.0.113.10');
    expect(auth.login).toHaveBeenCalledWith(dto);
  });

  it('rejects a blocked login before password verification', async () => {
    redis.allowAuthLogin.mockResolvedValue(false);
    await expect(controller.login({ identifier: 'chat_user' } as never, request()))
      .rejects.toBeInstanceOf(TooManyRequestsException);
    expect(auth.login).not.toHaveBeenCalled();
  });

  it('fails closed when shared login protection is unavailable', async () => {
    redis.allowAuthLogin.mockRejectedValue(new Error('Redis unavailable'));
    await expect(controller.login({ identifier: 'chat_user' } as never, request()))
      .rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(auth.login).not.toHaveBeenCalled();
  });

  it('uses the socket address when the framework IP is unavailable', async () => {
    await controller.login({ identifier: 'chat_user' } as never, request(''));
    expect(redis.allowAuthLogin).toHaveBeenCalledWith('chat_user', '203.0.113.11');
  });
});
