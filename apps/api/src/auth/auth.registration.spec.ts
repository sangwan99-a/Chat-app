import { AuthService } from './auth.service';

describe('AuthService registration transaction', () => {
  const dto = {
    username: 'alice', displayName: ' Alice ', email: 'ALICE@example.com',
    password: 'a-strong-password',
    installationId: '11111111-1111-4111-8111-111111111111',
    installationLabel: 'Chat app',
  };

  function setup() {
    const tx: any = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: 'user-1' }]),
      user: { create: jest.fn().mockResolvedValue({
        id: 'user-1', username: 'alice', displayName: 'Alice', createdAt: new Date(0),
      }) },
      clientInstallation: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({}),
      },
      refreshSession: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma: any = {
      $transaction: jest.fn(async (callback: (client: any) => unknown) => callback(tx)),
    };
    const jwt = { signAsync: jest.fn().mockResolvedValue('signed-access-token') };
    const config = { get: jest.fn().mockReturnValue('s'.repeat(48)) };
    return { tx, prisma, jwt, service: new AuthService(prisma, jwt as any, config as any) };
  }

  it('creates the account, installation and first refresh session in one transaction', async () => {
    const { tx, prisma, jwt, service } = setup();
    const result = await service.register(dto);

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.user.create).toHaveBeenCalledWith({
      data: {
        username: 'alice', displayName: 'Alice', email: 'alice@example.com',
        passwordHash: expect.any(String),
      },
      select: { id: true, username: true, displayName: true, createdAt: true },
    });
    expect(tx.$queryRaw).toHaveBeenCalled();
    expect(tx.clientInstallation.upsert).toHaveBeenCalledWith({
      where: { id: dto.installationId },
      create: { id: dto.installationId, userId: 'user-1', label: 'Chat app' },
      update: { lastSeenAt: expect.any(Date), label: 'Chat app' },
    });
    expect(tx.refreshSession.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'user-1', installationId: dto.installationId,
        familyId: expect.any(String), tokenHash: expect.any(String), expiresAt: expect.any(Date),
      }),
    });
    expect(result.user.id).toBe('user-1');
    expect(result.accessToken).toBe('signed-access-token');
    expect(result.refreshToken).toMatch(/^[A-Za-z0-9_-]{64}$/);
    expect(jwt.signAsync).toHaveBeenCalledTimes(1);
    expect(tx.user.create.mock.invocationCallOrder[0])
      .toBeLessThan(tx.$queryRaw.mock.invocationCallOrder[0]);
    expect(tx.$queryRaw.mock.invocationCallOrder[0])
      .toBeLessThan(tx.clientInstallation.upsert.mock.invocationCallOrder[0]);
    expect(tx.clientInstallation.upsert.mock.invocationCallOrder[0])
      .toBeLessThan(tx.refreshSession.create.mock.invocationCallOrder[0]);
  });

  it('propagates initial session write failure so the enclosing transaction rolls back', async () => {
    const { tx, prisma, service } = setup();
    tx.refreshSession.create.mockRejectedValue(new Error('database unavailable'));
    await expect(service.register(dto)).rejects.toThrow('database unavailable');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.user.create).toHaveBeenCalledTimes(1);
    expect(tx.refreshSession.create).toHaveBeenCalledTimes(1);
  });
});
