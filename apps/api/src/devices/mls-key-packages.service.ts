import { createHash } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../database/prisma.service';
import { PublishMlsKeyPackagesDto } from './mls-key-package.dto';

const MAX_PACKAGE_BYTES = 24 * 1024;
const PACKAGE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

@Injectable()
export class MlsKeyPackagesService {
  constructor(private readonly prisma: PrismaService) {}

  async publish(userId: string, installationId: string, deviceId: string, dto: PublishMlsKeyPackagesDto) {
    const decoded = dto.keyPackages.map((encoded) => {
      const bytes = Buffer.from(encoded, 'base64');
      if (bytes.length === 0 || bytes.length > MAX_PACKAGE_BYTES ||
          bytes.toString('base64') !== encoded) {
        throw new BadRequestException('Each MLS KeyPackage must be canonical Base64 and between 1 byte and 24 KiB');
      }
      return bytes;
    });
    const hashes = decoded.map((value) => createHash('sha256').update(value).digest('hex'));
    if (new Set(hashes).size !== hashes.length) {
      throw new ConflictException('Duplicate MLS KeyPackages are not allowed in one batch');
    }

    const expiresAt = new Date(Date.now() + PACKAGE_TTL_MS);
    return this.prisma.$transaction(async (tx) => {
      const active = await tx.device.findFirst({
        where: {
          id: deviceId, userId, installationId, revokedAt: null,
          installation: { is: { revokedAt: null } },
        },
        select: { id: true },
      });
      if (!active) throw new ForbiddenException('An active device linked to this installation is required');

      await tx.mlsKeyPackage.deleteMany({ where: { deviceId, expiresAt: { lte: new Date() } } });
      const inserted = await tx.mlsKeyPackage.createMany({
        data: decoded.map((serializedPackage, index) => ({
          deviceId,
          packageHash: hashes[index],
          serializedPackage,
          expiresAt,
        })),
        skipDuplicates: true,
      });
      return { published: inserted.count, expiresAt };
    });
  }

  async claimForUser(username: string) {
    const user = await this.prisma.user.findUnique({ where: { username }, select: { id: true } });
    if (!user) throw new NotFoundException('User not found');

    // Claim is a conditional update inside a transaction: concurrent callers
    // cannot consume the same one-time KeyPackage successfully.
    return this.prisma.$transaction(async (tx) => {
      const candidate = await tx.mlsKeyPackage.findFirst({
        where: {
          consumedAt: null,
          expiresAt: { gt: new Date() },
          device: {
            userId: user.id,
            revokedAt: null,
            installation: { is: { revokedAt: null } },
          },
        },
        orderBy: { createdAt: 'asc' },
        select: { id: true, deviceId: true, serializedPackage: true, packageHash: true },
      });
      if (!candidate) throw new NotFoundException('No available MLS KeyPackage for this user');

      const claimed = await tx.mlsKeyPackage.updateMany({
        where: {
          id: candidate.id,
          consumedAt: null,
          expiresAt: { gt: new Date() },
          device: { is: { revokedAt: null, installation: { is: { revokedAt: null } } } },
        },
        data: { consumedAt: new Date() },
      });
      if (claimed.count !== 1) throw new ConflictException('MLS KeyPackage was claimed concurrently; retry');
      return {
        deviceId: candidate.deviceId,
        packageId: candidate.id,
        packageHash: candidate.packageHash,
        keyPackage: Buffer.from(candidate.serializedPackage).toString('base64'),
      };
    });
  }
  @Cron(CronExpression.EVERY_HOUR)
  async purgeExpiredPackages(): Promise<void> {
    const now = new Date();
    // Keep each run bounded, but drain a backlog over several batches.
    for (let batch = 0; batch < 10; batch += 1) {
      const expired = await this.prisma.mlsKeyPackage.findMany({
        where: { OR: [{ expiresAt: { lte: now } }, { consumedAt: { not: null } }] },
        orderBy: { createdAt: 'asc' },
        take: 500,
        select: { id: true },
      });
      if (expired.length === 0) return;
      await this.prisma.mlsKeyPackage.deleteMany({
        where: {
          id: { in: expired.map((item) => item.id) },
          OR: [{ expiresAt: { lte: now } }, { consumedAt: { not: null } }],
        },
      });
      if (expired.length < 500) return;
    }
  }

}
