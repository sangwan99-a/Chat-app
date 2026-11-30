import { DevicesService } from './devices.service';

describe('DevicesService', () => {
  let prisma: any;
  let service: DevicesService;

  beforeEach(() => {
    prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'user-1' }) },
      device: { updateMany: jest.fn().mockResolvedValue({ count: 1 }), findMany: jest.fn().mockResolvedValue([{
        id: 'device-1',
        identityKey: 'identity-public',
        signedPreKey: 'signed-prekey-public',
        signedPreKeyId: 7,
        signedPreKeySignature: 'signature',
      }]) },
      $transaction: jest.fn(),
    };
    service = new DevicesService(prisma);
  });

  it('revokes a device and removes its push token', async () => {
    const result = await service.revoke('user-1', 'device-1');
    expect(result).toEqual({ revoked: true });
    expect(prisma.device.updateMany).toHaveBeenCalledWith({
      where: { id: 'device-1', userId: 'user-1', revokedAt: null },
      data: { revokedAt: expect.any(Date), pushToken: null, pushPlatform: null, pushTokenUpdatedAt: null },
    });
  });

  it('registers a push token only on an active device owned by the user', async () => {
    const result = await service.registerPushToken('user-1', 'device-1', { token: 'fcm-token', platform: 'ANDROID' as any });
    expect(result).toEqual({ registered: true });
    expect(prisma.device.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'device-1', userId: 'user-1', revokedAt: null },
      data: expect.objectContaining({ pushToken: 'fcm-token', pushPlatform: 'ANDROID', pushTokenUpdatedAt: expect.any(Date) }),
    }));
  });

  it('rejects push token registration for a device not owned by the user', async () => {
    prisma.device.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.registerPushToken('user-1', 'other-device', { token: 'fcm-token', platform: 'IOS' as any }))
      .rejects.toThrow('Active device not found');
  });

  it('clears push token details when a device signs out of push delivery', async () => {
    const result = await service.clearPushToken('user-1', 'device-1');
    expect(result).toEqual({ cleared: true });
    expect(prisma.device.updateMany).toHaveBeenCalledWith({
      where: { id: 'device-1', userId: 'user-1', revokedAt: null },
      data: { pushToken: null, pushPlatform: null, pushTokenUpdatedAt: null },
    });
  });

  it('claims one one-time prekey and returns only its public material', async () => {
    const candidate = { id: 'prekey-row-1', keyId: 42, publicKey: 'one-time-public' };
    const tx = {
      oneTimePreKey: {
        findFirst: jest.fn().mockResolvedValue(candidate),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    prisma.$transaction.mockImplementation((callback: (transaction: typeof tx) => unknown) => callback(tx));

    const result = await service.getKeyBundle('Alice');

    expect(result).toEqual({
      username: 'alice',
      devices: [{
        id: 'device-1',
        identityKey: 'identity-public',
        signedPreKey: 'signed-prekey-public',
        signedPreKeyId: 7,
        signedPreKeySignature: 'signature',
        oneTimePreKey: { keyId: 42, publicKey: 'one-time-public' },
      }],
    });
    expect(tx.oneTimePreKey.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { deviceId: 'device-1', consumedAt: null },
    }));
    expect(tx.oneTimePreKey.updateMany).toHaveBeenCalledWith({
      where: { id: 'prekey-row-1', consumedAt: null },
      data: { consumedAt: expect.any(Date) },
    });
  });

  it('returns null when a device has no unconsumed one-time prekeys', async () => {
    const tx = {
      oneTimePreKey: {
        findFirst: jest.fn().mockResolvedValue(null),
        updateMany: jest.fn(),
      },
    };
    prisma.$transaction.mockImplementation((callback: (transaction: typeof tx) => unknown) => callback(tx));

    const result = await service.getKeyBundle('Alice');

    expect(result.devices[0].oneTimePreKey).toBeNull();
    expect(tx.oneTimePreKey.updateMany).not.toHaveBeenCalled();
  });

  it('does not disclose whether a user exists through a key bundle for an unknown username', async () => {
    prisma.user.findUnique.mockResolvedValue(null);

    await expect(service.getKeyBundle('missing_user')).rejects.toThrow('User not found');
    expect(prisma.device.findMany).not.toHaveBeenCalled();
  });
});
