import { DevicesService } from './devices.service';

describe('DevicesService', () => {
  let prisma: any;
  let service: DevicesService;

  beforeEach(() => {
    prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'user-1' }) },
      device: { findMany: jest.fn().mockResolvedValue([{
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
