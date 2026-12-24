import { UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { AuthService } from './auth.service';

jest.mock('argon2', () => ({
  hash: jest.fn().mockResolvedValue('new-argon2-hash'),
  verify: jest.fn(),
}));

describe('AuthService changePassword', () => {
  const tx: any = {
    $queryRaw: jest.fn().mockResolvedValue([{ id: 'user-1' }]),
    user: {
      findUnique: jest.fn().mockResolvedValue({ passwordHash: 'old-hash' }),
      update: jest.fn().mockResolvedValue({}),
    },
    refreshSession: { updateMany: jest.fn().mockResolvedValue({ count: 2 }) },
  };
  const prisma: any = {
    user: { findUnique: jest.fn(), update: jest.fn().mockResolvedValue({}) },
    refreshSession: { updateMany: jest.fn().mockResolvedValue({ count: 2 }) },
    $transaction: jest.fn(),
  };
  const service = new AuthService(prisma, {} as any, {} as any);

  beforeEach(() => {
    jest.clearAllMocks();
    tx.$queryRaw.mockResolvedValue([{ id: 'user-1' }]);
    tx.user.findUnique.mockResolvedValue({ passwordHash: 'old-hash' });
    prisma.$transaction.mockImplementation((callback: (transaction: any) => unknown) => callback(tx));
  });

  it('verifies the current password, hashes the replacement and revokes all sessions', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'user-1', passwordHash: 'old-hash' });
    (argon2.verify as jest.Mock).mockResolvedValue(true);
    await expect(service.changePassword('user-1', 'current-password', 'replacement-password'))
      .resolves.toEqual({ changed: true, sessionsRevoked: true });
    expect(argon2.verify).toHaveBeenCalledWith('old-hash', 'current-password');
    expect(argon2.hash).toHaveBeenCalledWith('replacement-password', expect.objectContaining({ type: argon2.argon2id }));
    expect(tx.$queryRaw).toHaveBeenCalled();
    expect(tx.user.findUnique).toHaveBeenCalledWith({ where: { id: 'user-1' }, select: { passwordHash: true } });
    expect(tx.user.update).toHaveBeenCalledWith({ where: { id: 'user-1' }, data: { passwordHash: 'new-argon2-hash' } });
    expect(tx.refreshSession.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', revokedAt: null }, data: { revokedAt: expect.any(Date) },
    });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('rejects an incorrect current password without changing credentials or sessions', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'user-1', passwordHash: 'old-hash' });
    (argon2.verify as jest.Mock).mockResolvedValue(false);
    await expect(service.changePassword('user-1', 'wrong-password', 'replacement-password'))
      .rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.user.update).not.toHaveBeenCalled();
    expect(tx.refreshSession.updateMany).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects if another password change wins before the account row lock', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'user-1', passwordHash: 'old-hash' });
    tx.user.findUnique.mockResolvedValue({ passwordHash: 'newer-hash' });
    (argon2.verify as jest.Mock).mockResolvedValue(true);

    await expect(service.changePassword('user-1', 'current-password', 'replacement-password'))
      .rejects.toBeInstanceOf(UnauthorizedException);

    expect(tx.user.update).not.toHaveBeenCalled();
    expect(tx.refreshSession.updateMany).not.toHaveBeenCalled();
  });

  it('rejects reusing the current password', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'user-1', passwordHash: 'old-hash' });
    (argon2.verify as jest.Mock).mockResolvedValue(true);
    await expect(service.changePassword('user-1', 'same-password-123', 'same-password-123'))
      .rejects.toBeInstanceOf(UnauthorizedException);
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(prisma.refreshSession.updateMany).not.toHaveBeenCalled();
  });

  it('rejects accounts without a password credential', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'user-1', passwordHash: null });
    await expect(service.changePassword('user-1', 'current-password', 'replacement-password'))
      .rejects.toBeInstanceOf(UnauthorizedException);
    expect(argon2.verify).not.toHaveBeenCalled();
  });
});
