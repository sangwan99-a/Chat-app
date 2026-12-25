import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { MlsKeyPackagesService } from './mls-key-packages.service';

describe('MlsKeyPackagesService', () => {
  const tx = {
    device: { findFirst: jest.fn() },
    mlsKeyPackage: {
      deleteMany: jest.fn(),
      createMany: jest.fn(),
      findFirst: jest.fn(),
      updateMany: jest.fn(),
    },
  };
  const prisma = {
    user: { findUnique: jest.fn() },
    $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
  };
  let service: MlsKeyPackagesService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new MlsKeyPackagesService(prisma as never);
    tx.device.findFirst.mockResolvedValue({ id: 'device-1' });
    tx.mlsKeyPackage.deleteMany.mockResolvedValue({ count: 0 });
    tx.mlsKeyPackage.createMany.mockResolvedValue({ count: 1 });
  });

  it('publishes only bounded canonical public KeyPackages for an active installation', async () => {
    const result = await service.publish('user-1', 'installation-1', 'device-1', {
      keyPackages: [Buffer.from('opaque-public-package').toString('base64')],
    });
    expect(tx.device.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: 'device-1', userId: 'user-1', installationId: 'installation-1',
        revokedAt: null,
      }),
    }));
    expect(tx.mlsKeyPackage.createMany).toHaveBeenCalledWith(expect.objectContaining({
      data: [expect.objectContaining({
        deviceId: 'device-1',
        serializedPackage: Buffer.from('opaque-public-package'),
      })],
      skipDuplicates: true,
    }));
    expect(result.published).toBe(1);
    expect(result.expiresAt).toBeInstanceOf(Date);
  });

  it('rejects non-canonical Base64 instead of accepting Node permissive decoding', async () => {
    await expect(service.publish('user-1', 'installation-1', 'device-1', {
      keyPackages: ['YQ'],
    })).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.mlsKeyPackage.createMany).not.toHaveBeenCalled();
  });

  it('rejects a package larger than the relay limit', async () => {
    await expect(service.publish('user-1', 'installation-1', 'device-1', {
      keyPackages: [Buffer.alloc(24 * 1024 + 1).toString('base64')],
    })).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.mlsKeyPackage.createMany).not.toHaveBeenCalled();
  });

  it('does not publish from a revoked or foreign device', async () => {
    tx.device.findFirst.mockResolvedValue(null);
    await expect(service.publish('user-1', 'installation-1', 'device-1', {
      keyPackages: [Buffer.from('package').toString('base64')],
    })).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.mlsKeyPackage.createMany).not.toHaveBeenCalled();
  });

  it('claims an unexpired package once and returns opaque bytes', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'peer-user' });
    tx.mlsKeyPackage.findFirst.mockResolvedValue({
      id: 'package-1',
      deviceId: 'peer-device',
      packageHash: 'a'.repeat(64),
      serializedPackage: Buffer.from('opaque-public-package'),
    });
    tx.mlsKeyPackage.updateMany.mockResolvedValue({ count: 1 });

    const result = await service.claimForUser('peer');
    expect(tx.mlsKeyPackage.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'package-1', consumedAt: null }),
      data: expect.objectContaining({ consumedAt: expect.any(Date) }),
    }));
    expect(tx.mlsKeyPackage.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        device: { is: { revokedAt: null, installation: { is: { revokedAt: null } } } },
      }),
    }));
    expect(result.keyPackage).toBe(Buffer.from('opaque-public-package').toString('base64'));
    expect(result.deviceId).toBe('peer-device');
  });

  it('rejects a package already claimed concurrently', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'peer-user' });
    tx.mlsKeyPackage.findFirst.mockResolvedValue({
      id: 'package-1',
      deviceId: 'peer-device',
      packageHash: 'b'.repeat(64),
      serializedPackage: Buffer.from('package'),
    });
    tx.mlsKeyPackage.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.claimForUser('peer')).rejects.toBeInstanceOf(ConflictException);
  });

  it('returns not found when the user has no unclaimed package', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'peer-user' });
    tx.mlsKeyPackage.findFirst.mockResolvedValue(null);
    await expect(service.claimForUser('peer')).rejects.toBeInstanceOf(NotFoundException);
  });
});
