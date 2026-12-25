import {
  BadRequestException, ConflictException, ForbiddenException, Inject,
  Injectable, NotFoundException, ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import {
  DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../database/prisma.service';

export const ATTACHMENT_S3 = Symbol('ATTACHMENT_S3');
const MAX_OBJECT_BYTES = 25 * 1024 * 1024;
const USER_QUOTA_BYTES = 500 * 1024 * 1024;
const UPLOAD_TTL_SECONDS = 15 * 60;
const DOWNLOAD_TTL_SECONDS = 5 * 60;
// Deliberately immutable: an environment variable alone must never activate
// attachment transfer before the reviewed MLS engine and client pipeline ship.
// Change only in the same reviewed release that satisfies every E2EE gate.
export const E2EE_PRODUCTION_RELEASE_APPROVED = false;

@Injectable()
export class AttachmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @Inject(ATTACHMENT_S3) private readonly s3: S3Client,
  ) {}

  private get bucket(): string {
    return this.config.get<string>('S3_BUCKET') ?? 'chat-attachments';
  }

  private assertEnabled(): void {
    if (!E2EE_PRODUCTION_RELEASE_APPROVED ||
        this.config.get<string>('ATTACHMENTS_ENABLED') !== 'true' ||
        this.config.get<string>('E2EE_PRODUCTION_READY') !== 'true') {
      throw new ServiceUnavailableException(
        'Encrypted attachments require both the storage switch and the independently validated E2EE production release gate.',
      );
    }
    if (!this.config.get<string>('S3_ENDPOINT') || !this.config.get<string>('S3_ACCESS_KEY')
      || !this.config.get<string>('S3_SECRET_KEY')) {
      throw new ServiceUnavailableException('Private attachment storage is not configured.');
    }
  }

  async createUpload(userId: string, conversationId: string, sizeBytes: number) {
    this.assertEnabled();
    if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > MAX_OBJECT_BYTES) {
      throw new BadRequestException('Encrypted attachment must be between 1 byte and 25 MiB.');
    }
    const result = await this.prisma.$transaction(async (tx) => {
      // Hold active membership while creating the reservation so a concurrent
      // leave/removal cannot race the authorization check.
      const membership = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Membership"
        WHERE "conversationId" = ${conversationId}::uuid AND "userId" = ${userId}::uuid
          AND "leftAt" IS NULL FOR SHARE`;
      if (membership.length === 0) {
        throw new ForbiddenException('You are not an active member of this conversation');
      }
      // Serialize quota checks for this account so concurrent upload intents
      // cannot all pass against the same remaining allowance.
      const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "User"
        WHERE "id" = ${userId}::uuid FOR UPDATE`;
      if (locked.length === 0) throw new NotFoundException('Account not found');
      const usage = await tx.attachment.aggregate({
        where: { uploaderId: userId, OR: [
          { state: 'READY' },
          { state: 'PENDING', expiresAt: { gt: new Date() } },
        ] },
        _sum: { sizeBytes: true },
      });
      const used = Number(usage._sum.sizeBytes ?? 0n);
      if (used + sizeBytes > USER_QUOTA_BYTES) {
        throw new ConflictException('Your encrypted attachment storage quota has been reached.');
      }
      const id = randomUUID();
      const objectKey = `objects/${id}`;
      const expiresAt = new Date(Date.now() + UPLOAD_TTL_SECONDS * 1000);
      const attachment = await tx.attachment.create({
        data: { id, conversationId, uploaderId: userId, objectKey, sizeBytes: BigInt(sizeBytes), state: 'PENDING', expiresAt },
        select: { id: true, sizeBytes: true, expiresAt: true },
      });
      return attachment;
    });

    try {
      const uploadUrl = await getSignedUrl(this.s3, new PutObjectCommand({
        Bucket: this.bucket,
        Key: `objects/${result.id}`,
        ContentType: 'application/octet-stream',
      }), { expiresIn: UPLOAD_TTL_SECONDS });
      return {
        attachmentId: result.id,
        uploadUrl,
        method: 'PUT',
        headers: { 'content-type': 'application/octet-stream' },
        sizeBytes: Number(result.sizeBytes),
        expiresAt: result.expiresAt,
        requiredClientBehavior: 'Upload ciphertext only. Encrypt locally before any network request.',
      };
    } catch {
      await this.prisma.attachment.delete({ where: { id: result.id } }).catch(() => undefined);
      throw new ServiceUnavailableException('Could not prepare private attachment storage.');
    }
  }

  async completeUpload(userId: string, conversationId: string, attachmentId: string) {
    this.assertEnabled();
    const attachment = await this.prisma.attachment.findFirst({
      where: { id: attachmentId, conversationId, uploaderId: userId },
    });
    if (!attachment) throw new NotFoundException('Attachment not found');
    if (attachment.expiresAt <= new Date()) {
      throw new ConflictException('The upload slot expired. Create a new attachment upload.');
    }
    try {
      const head = await this.s3.send(new HeadObjectCommand({
        Bucket: this.bucket, Key: attachment.objectKey,
      }));
      if (Number(head.ContentLength) !== Number(attachment.sizeBytes)) {
        throw new BadRequestException('Uploaded object size does not match its reserved size.');
      }
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new ConflictException('The encrypted upload is not available or is incomplete.');
    }
    await this.prisma.$transaction(async (tx) => {
      const membership = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Membership"
        WHERE "conversationId" = ${conversationId}::uuid AND "userId" = ${userId}::uuid
          AND "leftAt" IS NULL FOR SHARE`;
      if (membership.length === 0) {
        throw new ForbiddenException('You are not an active member of this conversation');
      }
      const updated = await tx.attachment.updateMany({
        where: { id: attachmentId, uploaderId: userId, conversationId, state: 'PENDING', expiresAt: { gt: new Date() } },
        data: { state: 'READY', readyAt: new Date() },
      });
      if (updated.count === 0) {
        const current = await tx.attachment.findFirst({ where: { id: attachmentId, uploaderId: userId }, select: { state: true } });
        if (current?.state !== 'READY') throw new ConflictException('Attachment upload could not be finalized.');
      }
    });
    return { attachmentId, state: 'READY' as const };
  }

  async createDownload(userId: string, conversationId: string, attachmentId: string) {
    this.assertEnabled();
    const download = await this.prisma.$transaction(async (tx) => {
      const membership = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Membership"
        WHERE "conversationId" = ${conversationId}::uuid AND "userId" = ${userId}::uuid
          AND "leftAt" IS NULL FOR SHARE`;
      if (membership.length === 0) {
        throw new ForbiddenException('You are not an active member of this conversation');
      }
      const attachment = await tx.attachment.findFirst({
        where: { id: attachmentId, conversationId, state: 'READY' },
        select: { objectKey: true, sizeBytes: true },
      });
      if (!attachment) throw new NotFoundException('Attachment not found');
      const downloadUrl = await getSignedUrl(this.s3, new GetObjectCommand({
        Bucket: this.bucket, Key: attachment.objectKey,
      }), { expiresIn: DOWNLOAD_TTL_SECONDS });
      return { downloadUrl, sizeBytes: Number(attachment.sizeBytes) };
    });
    return {
      downloadUrl: download.downloadUrl,
      method: 'GET',
      sizeBytes: download.sizeBytes,
      expiresInSeconds: DOWNLOAD_TTL_SECONDS,
      requiredClientBehavior: 'Download ciphertext only, then authenticate and decrypt locally.',
    };
  }

  @Cron(CronExpression.EVERY_10_MINUTES)
  async purgeExpiredUploadSlots(): Promise<void> {
    // Abandoned PUT reservations are removed in bounded batches. A failed
    // object deletion leaves its row for the next pass rather than orphaning it.
    const expired = await this.prisma.attachment.findMany({
      where: { state: 'PENDING', expiresAt: { lte: new Date() } },
      orderBy: { expiresAt: 'asc' },
      take: 100,
      select: { id: true, objectKey: true },
    });
    for (const item of expired) {
      try {
        await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: item.objectKey }));
        await this.prisma.attachment.deleteMany({
          where: { id: item.id, state: 'PENDING', expiresAt: { lte: new Date() } },
        });
      } catch {
        // Retry on the next scheduled pass. Never log object URLs or payload data.
      }
    }
  }

  async remove(userId: string, conversationId: string, attachmentId: string) {
    this.assertEnabled();
    await this.prisma.$transaction(async (tx) => {
      // Hold membership authorization through the storage deletion and row
      // removal so a departed uploader cannot delete conversation content.
      const membership = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Membership"
        WHERE "conversationId" = ${conversationId}::uuid AND "userId" = ${userId}::uuid
          AND "leftAt" IS NULL FOR SHARE`;
      if (membership.length === 0) {
        throw new ForbiddenException('You are not an active member of this conversation');
      }
      const attachment = await tx.attachment.findFirst({
        where: { id: attachmentId, conversationId, uploaderId: userId },
        select: { id: true, objectKey: true },
      });
      if (!attachment) throw new NotFoundException('Attachment not found');
      try {
        await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: attachment.objectKey }));
      } catch {
        throw new ServiceUnavailableException('Attachment storage is temporarily unavailable.');
      }
      await tx.attachment.delete({ where: { id: attachment.id } });
    });
    return { deleted: true, attachmentId };
  }
}
