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
export const ATTACHMENT_PUBLIC_S3 = Symbol('ATTACHMENT_PUBLIC_S3');
const MAX_OBJECT_BYTES = 25 * 1024 * 1024;
const USER_QUOTA_BYTES = 500 * 1024 * 1024;
const UPLOAD_TTL_SECONDS = 15 * 60;
const DOWNLOAD_TTL_SECONDS = 5 * 60;
@Injectable()
export class AttachmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @Inject(ATTACHMENT_S3) private readonly s3: S3Client,
    @Inject(ATTACHMENT_PUBLIC_S3) private readonly publicS3: S3Client,
  ) {}

  private get bucket(): string {
    return this.config.get<string>('S3_BUCKET') ?? 'chat-attachments';
  }

  private assertEnabled(): void {
    if (this.config.get<string>('ATTACHMENTS_ENABLED') !== 'true') {
      throw new ServiceUnavailableException('File attachments are not enabled on this server.');
    }
    if (!this.config.get<string>('S3_ENDPOINT') || !this.config.get<string>('S3_ACCESS_KEY')
      || !this.config.get<string>('S3_SECRET_KEY')) {
      throw new ServiceUnavailableException('Private attachment storage is not configured.');
    }
  }

  async createUpload(userId: string, conversationId: string, sizeBytes: number) {
    this.assertEnabled();
    if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > MAX_OBJECT_BYTES) {
      throw new BadRequestException('Attachment must be between 1 byte and 25 MiB.');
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
          // A DELETING object still occupies storage until S3 deletion succeeds.
          { state: 'DELETING' },
        ] },
        _sum: { sizeBytes: true },
      });
      const used = Number(usage._sum.sizeBytes ?? 0n);
      if (used + sizeBytes > USER_QUOTA_BYTES) {
        throw new ConflictException('Your file storage quota has been reached.');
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
      const uploadUrl = await getSignedUrl(this.publicS3, new PutObjectCommand({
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
        requiredClientBehavior: 'Upload the selected file bytes using this short-lived URL.',
      };
    } catch {
      await this.prisma.attachment.delete({ where: { id: result.id } }).catch(() => undefined);
      throw new ServiceUnavailableException('Could not prepare private attachment storage.');
    }
  }

  async completeUpload(userId: string, conversationId: string, attachmentId: string) {
    this.assertEnabled();
    // Authorize membership before probing object storage. Keep this as a
    // short transaction; the finalization transaction below re-checks and
    // locks membership again after the external HEAD request.
    const attachment = await this.prisma.$transaction(async (tx) => {
      const membership = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Membership"
        WHERE "conversationId" = ${conversationId}::uuid AND "userId" = ${userId}::uuid
          AND "leftAt" IS NULL FOR SHARE`;
      if (membership.length === 0) {
        throw new ForbiddenException('You are not an active member of this conversation');
      }
      const owned = await tx.attachment.findFirst({
        where: { id: attachmentId, conversationId, uploaderId: userId },
      });
      if (!owned) throw new NotFoundException('Attachment not found');
      return owned;
    });
    if (attachment.expiresAt <= new Date()) {
      throw new ConflictException('The upload slot expired. Create a new attachment upload.');
    }
    try {
      const head = await this.s3.send(new HeadObjectCommand({
        Bucket: this.bucket, Key: attachment.objectKey,
      }));
      if (Number(head.ContentLength) !== Number(attachment.sizeBytes)) {
        // A completed PUT with the wrong byte count must not remain billable
        // storage outside the uploader's quota. Claim only a still-pending
        // reservation; a concurrent successful finalization wins safely.
        const claimed = await this.prisma.$transaction((tx) => tx.attachment.updateMany({
          where: {
            id: attachmentId,
            conversationId,
            uploaderId: userId,
            state: 'PENDING',
          },
          data: { state: 'DELETING' },
        }));
        if (claimed.count === 1) {
          try {
            await this.s3.send(new DeleteObjectCommand({
              Bucket: this.bucket,
              Key: attachment.objectKey,
            }));
            await this.prisma.attachment.deleteMany({
              where: { id: attachmentId, state: 'DELETING' },
            });
          } catch {
            // The DELETING reservation remains charged to quota and is retried
            // by purgeExpiredUploadSlots; never forget a failed object delete.
          }
        }
        throw new BadRequestException('Uploaded object size does not match its reserved size.');
      }
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new ConflictException('The uploaded file is not available or is incomplete.');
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
      const downloadUrl = await getSignedUrl(this.publicS3, new GetObjectCommand({
        Bucket: this.bucket,
        Key: attachment.objectKey,
        // Treat every user-supplied file as an opaque download. Never let a
        // browser infer an executable/inline content type from stored bytes.
        ResponseContentType: 'application/octet-stream',
        ResponseContentDisposition: 'attachment',
        ResponseCacheControl: 'private, no-store',
      }), { expiresIn: DOWNLOAD_TTL_SECONDS });
      return { downloadUrl, sizeBytes: Number(attachment.sizeBytes) };
    });
    return {
      downloadUrl: download.downloadUrl,
      method: 'GET',
      sizeBytes: download.sizeBytes,
      expiresInSeconds: DOWNLOAD_TTL_SECONDS,
      requiredClientBehavior: 'Download the file using this short-lived URL.',
    };
  }

  @Cron(CronExpression.EVERY_10_MINUTES)
  async purgeExpiredUploadSlots(): Promise<void> {
    // Abandoned PUT reservations are removed in bounded batches. A failed
    // object deletion leaves its row for the next pass rather than orphaning it.
    const now = new Date();
    // READY uploads without a committed FILE message are retained for a full
    // day to tolerate slow clients and uncertain message-send retries.
    const orphanCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    // Claim rows before touching object storage. FOR UPDATE SKIP LOCKED makes
    // concurrent sweepers cooperate; FILE sends take a conflicting share lock.
    const expired = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string; objectKey: string }>>`
        SELECT a."id", a."objectKey" FROM "Attachment" a
        WHERE (
            a."state" = 'DELETING'
            OR (a."state" = 'PENDING' AND a."expiresAt" <= ${now})
            OR (a."state" = 'READY' AND a."readyAt" <= ${orphanCutoff})
          )
          AND NOT EXISTS (
            SELECT 1 FROM "Message" m
            WHERE m."kind" = 'FILE'
              AND (m."content"::jsonb ->> 'attachmentId') = a."id"::text
          )
        ORDER BY a."expiresAt" ASC
        LIMIT 100
        FOR UPDATE OF a SKIP LOCKED`;
      const ids = rows.map((row) => row.id);
      if (ids.length > 0) {
        await tx.attachment.updateMany({
          where: {
            id: { in: ids },
            OR: [
              { state: 'PENDING', expiresAt: { lte: now } },
              { state: 'READY', readyAt: { lte: orphanCutoff } },
            ],
          },
          data: { state: 'DELETING' },
        });
      }
      return rows;
    });
    for (const item of expired) {
      try {
        await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: item.objectKey }));
        await this.prisma.attachment.deleteMany({
          where: { id: item.id, state: 'DELETING' },
        });
      } catch {
        // Keep DELETING for retry after a transient storage/database failure.
        // Never log object URLs or payload data.
      }
    }
  }

  async remove(userId: string, conversationId: string, attachmentId: string) {
    this.assertEnabled();

    // Persist deletion intent before object-storage I/O. The scheduled sweeper
    // can recover this state if the process exits between the two operations.
    const attachment = await this.prisma.$transaction(async (tx) => {
      const membership = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Membership"
        WHERE "conversationId" = ${conversationId}::uuid AND "userId" = ${userId}::uuid
          AND "leftAt" IS NULL FOR SHARE`;
      if (membership.length === 0) {
        throw new ForbiddenException('You are not an active member of this conversation');
      }
      // Lock the attachment row before checking message references. FILE sends
      // take FOR SHARE on this same row before inserting their message, so this
      // serializes deletion against the send transaction.
      const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Attachment"
        WHERE "id" = ${attachmentId}::uuid AND "conversationId" = ${conversationId}::uuid
          AND "uploaderId" = ${userId}::uuid FOR UPDATE`;
      if (locked.length === 0) throw new NotFoundException('Attachment not found');
      const existing = await tx.attachment.findFirst({
        where: { id: attachmentId, conversationId, uploaderId: userId },
        select: { id: true, objectKey: true, state: true },
      });
      if (!existing) throw new NotFoundException('Attachment not found');
      const referenced = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Message"
        WHERE "kind" = 'FILE'
          AND ("content"::jsonb ->> 'attachmentId') = ${attachmentId}
        LIMIT 1`;
      if (referenced.length > 0) {
        throw new ConflictException('This file is attached to a sent message. Delete the message instead.');
      }

      const claimed = await tx.attachment.updateMany({
        where: {
          id: attachmentId,
          conversationId,
          uploaderId: userId,
          state: { in: ['PENDING', 'READY', 'DELETING'] },
        },
        data: { state: 'DELETING' },
      });
      if (claimed.count !== 1) throw new ConflictException('Attachment is already being changed.');
      return { id: existing.id, objectKey: existing.objectKey };
    });

    try {
      await this.s3.send(new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: attachment.objectKey,
      }));
    } catch {
      // Keep DELETING for the scheduled cleanup job to retry.
      throw new ServiceUnavailableException('Attachment deletion is queued for retry.');
    }

    await this.prisma.attachment.deleteMany({
      where: { id: attachment.id, uploaderId: userId, conversationId, state: 'DELETING' },
    });
    return { deleted: true, attachmentId };
  }
}
