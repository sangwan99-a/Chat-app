import { createHash } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, GoneException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { PublishMlsKeyPackagesDto } from './mls-key-package.dto';

const MAX_PACKAGE_BYTES = 24 * 1024;
const PACKAGE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CLAIM_RECOVERY_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

@Injectable()
export class MlsKeyPackagesService {
  constructor(private readonly prisma: PrismaService) {}

  private assertStoredPackageIntegrity(packageHash: string, serializedPackage: Uint8Array): Buffer {
    const bytes = Buffer.from(serializedPackage);
    const actualHash = createHash('sha256').update(bytes).digest('hex');
    if (bytes.length === 0 || bytes.length > MAX_PACKAGE_BYTES || packageHash.trim() !== actualHash) {
      throw new ServiceUnavailableException('Stored MLS KeyPackage failed its integrity check.');
    }
    return bytes;
  }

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
      // Hold both rows against revocation until the package batch commits.
      // A plain findFirst is insufficient: a concurrent device/installation
      // revocation could otherwise commit between authorization and insertion.
      const active = await tx.$queryRaw<Array<{ id: string }>>`SELECT d."id"
        FROM "Device" d
        INNER JOIN "ClientInstallation" i ON i."id" = d."installationId"
        WHERE d."id" = ${deviceId}::uuid
          AND d."userId" = ${userId}::uuid
          AND d."installationId" = ${installationId}::uuid
          AND d."revokedAt" IS NULL
          AND i."userId" = ${userId}::uuid
          AND i."revokedAt" IS NULL
        FOR SHARE OF d, i`;
      if (active.length === 0) {
        throw new ForbiddenException('An active device linked to this installation is required');
      }

      await tx.mlsKeyPackage.deleteMany({ where: { deviceId, expiresAt: { lte: new Date() } } });
      // The device row lock above serializes concurrent publishers, making
      // this per-device inventory ceiling reliable without a racy preflight.
      const pendingCount = await tx.mlsKeyPackage.count({
        where: { deviceId, consumedAt: null, expiresAt: { gt: new Date() } },
      });
      if (pendingCount + decoded.length > 100) {
        throw new BadRequestException('At most 100 unclaimed MLS KeyPackages are allowed per device');
      }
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

  private async lockActiveSourceDevice(
    tx: Prisma.TransactionClient,
    deviceId: string,
    ownerUserId: string,
  ): Promise<boolean> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT d."id"
      FROM "Device" d
      INNER JOIN "ClientInstallation" i ON i."id" = d."installationId"
      WHERE d."id" = ${deviceId}::uuid
        AND d."userId" = ${ownerUserId}::uuid
        AND d."revokedAt" IS NULL
        AND i."revokedAt" IS NULL
      FOR SHARE OF d, i`;
    return rows.length > 0;
  }

  async claimForUser(username: string, requesterUserId: string, claimId: string) {
    if (typeof claimId !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(claimId)) {
      throw new BadRequestException('MLS KeyPackage claim ID must contain 8 to 64 safe characters');
    }
    const user = await this.prisma.user.findUnique({ where: { username }, select: { id: true } });
    if (!user) throw new NotFoundException('User not found');

    const readExisting = async (client: PrismaService | Prisma.TransactionClient) => client.mlsKeyPackage.findFirst({
      where: { claimedByUserId: requesterUserId, claimId },
      select: {
        id: true, deviceId: true, packageHash: true, serializedPackage: true, expiresAt: true,
        device: { select: { userId: true, revokedAt: true, installation: { select: { revokedAt: true } } } },
      },
    });
    const toResult = (record: NonNullable<Awaited<ReturnType<typeof readExisting>>>) => {
      if (record.device.userId !== user.id) {
        throw new ConflictException('This claim ID has already been used for another recipient.');
      }
      if (record.expiresAt && record.expiresAt.getTime() <= Date.now()) {
        throw new GoneException('The claimed MLS KeyPackage has expired; request a new claim ID.');
      }
      if (record.device.revokedAt || record.device.installation?.revokedAt) {
        throw new ForbiddenException('The device holding this MLS KeyPackage is no longer active.');
      }
      const serializedPackage = this.assertStoredPackageIntegrity(record.packageHash, record.serializedPackage);
      return {
        deviceId: record.deviceId,
        packageId: record.id,
        packageHash: record.packageHash.trim(),
        keyPackage: serializedPackage.toString('base64'),
      };
    };
    const recover = async () => this.prisma.$transaction(async (tx) => {
      const prior = await readExisting(tx);
      if (!prior) return null;
      // Preserve recipient-mismatch semantics before attempting a lock scoped
      // to the requested recipient's active device.
      const result = toResult(prior);
      const activeDevice = await this.lockActiveSourceDevice(tx, prior.deviceId, user.id);
      if (!activeDevice) {
        throw new ForbiddenException('The device holding this MLS KeyPackage is no longer active.');
      }
      return result;
    });

    const prior = await recover();
    if (prior) return prior;

    try {
      return await this.prisma.$transaction(async (tx) => {
        const candidate = await tx.mlsKeyPackage.findFirst({
          where: {
            consumedAt: null,
            expiresAt: { gt: new Date() },
            device: { userId: user.id, revokedAt: null, installation: { is: { revokedAt: null } } },
          },
          orderBy: { createdAt: 'asc' },
          select: { id: true, deviceId: true, serializedPackage: true, packageHash: true },
        });
        if (!candidate) throw new NotFoundException('No available MLS KeyPackage for this user');

        // Hold the source device and installation active until the one-time
        // package claim commits. A concurrent revocation must wait.
        const activeDevice = await this.lockActiveSourceDevice(tx, candidate.deviceId, user.id);
        if (!activeDevice) {
          throw new ForbiddenException('The device holding this MLS KeyPackage is no longer active.');
        }

        const claimed = await tx.mlsKeyPackage.updateMany({
          where: {
            id: candidate.id, consumedAt: null, expiresAt: { gt: new Date() },
            device: { is: { revokedAt: null, installation: { is: { revokedAt: null } } } },
          },
          data: { consumedAt: new Date(), claimedByUserId: requesterUserId, claimId },
        });
        if (claimed.count !== 1) {
          // If another identical request won, recover its committed result
          // rather than burning the caller's retry after a lost response.
          const concurrent = await tx.mlsKeyPackage.findFirst({
            where: { claimedByUserId: requesterUserId, claimId },
            select: {
              id: true, deviceId: true, packageHash: true, serializedPackage: true, expiresAt: true,
              device: { select: { userId: true, revokedAt: true, installation: { select: { revokedAt: true } } } },
            },
          });
          if (concurrent) {
            const result = toResult(concurrent);
            const stillActive = await this.lockActiveSourceDevice(tx, concurrent.deviceId, user.id);
            if (!stillActive) {
              throw new ForbiddenException('The device holding this MLS KeyPackage is no longer active.');
            }
            return result;
          }
          throw new ConflictException('MLS KeyPackage was claimed concurrently; retry with the same claim ID.');
        }
        const serializedPackage = this.assertStoredPackageIntegrity(candidate.packageHash, candidate.serializedPackage);
        return {
          deviceId: candidate.deviceId, packageId: candidate.id, packageHash: candidate.packageHash.trim(),
          keyPackage: serializedPackage.toString('base64'),
        };
      });
    } catch (error) {
      // A competing request may consume the last available package between
      // our initial recovery lookup and candidate selection. Re-read the
      // requester/claim pair before returning NotFound to the caller.
      if (
        error instanceof NotFoundException ||
        (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
      ) {
        const recovered = await recover();
        if (recovered) return recovered;
      }
      throw error;
    }
  }

  @Cron(CronExpression.EVERY_HOUR)
  async purgeExpiredPackages(): Promise<void> {
    const now = new Date();
    const claimCutoff = new Date(now.getTime() - CLAIM_RECOVERY_RETENTION_MS);
    // Keep consumed claim records for seven days so a client can recover a
    // response lost in transit. Unconsumed expired packages are purged at once.
    for (let batch = 0; batch < 10; batch += 1) {
      const expired = await this.prisma.mlsKeyPackage.findMany({
        where: { OR: [
          { expiresAt: { lte: now }, consumedAt: null },
          { consumedAt: { lt: claimCutoff } },
        ] },
        orderBy: { createdAt: 'asc' },
        take: 500,
        select: { id: true },
      });
      if (expired.length === 0) return;
      await this.prisma.mlsKeyPackage.deleteMany({
        where: {
          id: { in: expired.map((item) => item.id) },
          OR: [
            { expiresAt: { lte: now }, consumedAt: null },
            { consumedAt: { lt: claimCutoff } },
          ],
        },
      });
      if (expired.length < 500) return;
    }
  }

}
