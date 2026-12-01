import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, PushPlatform } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { RegisterDeviceDto, RegisterPushTokenDto, UploadOneTimePreKeysDto } from './device.dto';

@Injectable()
export class DevicesService {
  constructor(private readonly prisma: PrismaService) {}

  async register(userId: string, dto: RegisterDeviceDto) {
    const device = await this.prisma.device.create({
      data: {
        userId,
        deviceLabel: dto.deviceLabel,
        identityKey: dto.identityKey,
        signedPreKey: dto.signedPreKey,
        signedPreKeyId: dto.signedPreKeyId,
        signedPreKeySignature: dto.signedPreKeySignature,
        oneTimePreKeys: {
          create: dto.oneTimePreKeys.map((key) => ({ keyId: key.keyId, publicKey: key.publicKey })),
        },
      },
      select: {
        id: true,
        deviceLabel: true,
        identityKey: true,
        signedPreKey: true,
        signedPreKeyId: true,
        signedPreKeySignature: true,
        createdAt: true,
        _count: { select: { oneTimePreKeys: true } },
      },
    });
    return { device };
  }

  async uploadOneTimePreKeys(userId: string, deviceId: string, dto: UploadOneTimePreKeysDto) {
    const keyIds = dto.oneTimePreKeys.map((key) => key.keyId);
    if (new Set(keyIds).size !== keyIds.length) {
      throw new BadRequestException('One-time prekey IDs must be unique within a batch');
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        // Touching the owned device row serializes concurrent replenishment and revocation.
        const active = await tx.device.updateMany({
          where: { id: deviceId, userId, revokedAt: null },
          data: { lastSeenAt: new Date() },
        });
        if (active.count !== 1) throw new NotFoundException('Active device not found');

        const pendingCount = await tx.oneTimePreKey.count({
          where: { deviceId, consumedAt: null },
        });
        if (pendingCount + dto.oneTimePreKeys.length > 100) {
          throw new BadRequestException('At most 100 unconsumed one-time prekeys are allowed per device');
        }

        const inserted = await tx.oneTimePreKey.createMany({
          data: dto.oneTimePreKeys.map((key) => ({
            deviceId,
            keyId: key.keyId,
            publicKey: key.publicKey,
          })),
        });
        return { uploaded: inserted.count, remaining: pendingCount + inserted.count };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('A one-time prekey ID is already registered for this device');
      }
      throw error;
    }
  }

  async listMine(userId: string) {
    const devices = await this.prisma.device.findMany({
      where: { userId, revokedAt: null },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        deviceLabel: true,
        lastSeenAt: true,
        createdAt: true,
        identityKey: true,
        signedPreKey: true,
        signedPreKeyId: true,
        signedPreKeySignature: true,
        _count: { select: { oneTimePreKeys: { where: { consumedAt: null } } } },
      },
    });
    return { devices };
  }

  async revoke(userId: string, deviceId: string) {
    const result = await this.prisma.device.updateMany({
      where: { id: deviceId, userId, revokedAt: null },
      data: { revokedAt: new Date(), pushToken: null, pushPlatform: null, pushTokenUpdatedAt: null },
    });
    if (result.count !== 1) throw new NotFoundException('Active device not found');
    return { revoked: true };
  }

  async registerPushToken(userId: string, deviceId: string, dto: RegisterPushTokenDto) {
    try {
      const result = await this.prisma.device.updateMany({
        where: { id: deviceId, userId, revokedAt: null },
        data: { pushToken: dto.token, pushPlatform: dto.platform as PushPlatform, pushTokenUpdatedAt: new Date() },
      });
      if (result.count !== 1) throw new NotFoundException('Active device not found');
      return { registered: true };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('This push token is already registered to another device');
      }
      throw error;
    }
  }

  async clearPushToken(userId: string, deviceId: string) {
    const result = await this.prisma.device.updateMany({
      where: { id: deviceId, userId, revokedAt: null },
      data: { pushToken: null, pushPlatform: null, pushTokenUpdatedAt: null },
    });
    if (result.count !== 1) throw new NotFoundException('Active device not found');
    return { cleared: true };
  }

  async getKeyBundle(username: string) {
    const user = await this.prisma.user.findUnique({
      where: { username: username.toLowerCase() },
      select: { id: true },
    });
    if (!user) throw new NotFoundException('User not found');

    const devices = await this.prisma.device.findMany({
      where: {
        userId: user.id,
        revokedAt: null,
        identityKey: { not: null },
        signedPreKey: { not: null },
        signedPreKeySignature: { not: null },
      },
      select: { id: true, identityKey: true, signedPreKey: true, signedPreKeyId: true, signedPreKeySignature: true },
    });

    const bundles = await Promise.all(devices.map(async (device) => {
      const oneTimePreKey = await this.prisma.$transaction(async (tx) => {
        for (let attempt = 0; attempt < 5; attempt += 1) {
          const candidate = await tx.oneTimePreKey.findFirst({
            where: { deviceId: device.id, consumedAt: null },
            orderBy: { createdAt: 'asc' },
            select: { id: true, keyId: true, publicKey: true },
          });
          if (!candidate) return null;
          const claimed = await tx.oneTimePreKey.updateMany({
            where: { id: candidate.id, consumedAt: null },
            data: { consumedAt: new Date() },
          });
          if (claimed.count === 1) return { keyId: candidate.keyId, publicKey: candidate.publicKey };
        }
        return null;
      });
      return { ...device, oneTimePreKey };
    }));

    return { username: username.toLowerCase(), devices: bundles };
  }
}
