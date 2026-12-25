import { UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { AuthService } from './auth.service';

jest.mock('argon2', () => ({
  hash: jest.fn(),
  verify: jest.fn(),
}));

describe('AuthService login credential race', () => {
  it('does not create a session when the password changes after verification', async () => {
    const tx: any = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: 'user-1' }]),
      user: { findUnique: jest.fn().mockResolvedValue({ passwordHash: 'new-hash' }) },
      clientInstallation: {
        findUnique: jest.fn(),
        upsert: jest.fn(),
      },
      refreshSession: { create: jest.fn() },
    };
    const prisma: any = {
      user: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'user-1', username: 'alice', displayName: 'Alice', passwordHash: 'verified-old-hash',
        }),
      },
      $transaction: jest.fn((callback: (transaction: any) => unknown) => callback(tx)),
    };
    const service = new AuthService(prisma, {} as any, {} as any);
    (argon2.verify as jest.Mock).mockResolvedValue(true);

    await expect(service.login({
      identifier: '  ALICE  ',
      password: 'correct-password',
      installationId: '00000000-0000-4000-8000-000000000001',
    })).rejects.toBeInstanceOf(UnauthorizedException);

    expect(prisma.user.findFirst).toHaveBeenCalledWith({ where: { OR: [{ username: 'alice' }, { email: 'alice' }] } });
    expect(tx.$queryRaw).toHaveBeenCalled();
    expect(tx.clientInstallation.upsert).not.toHaveBeenCalled();
    expect(tx.refreshSession.create).not.toHaveBeenCalled();
  });
});
