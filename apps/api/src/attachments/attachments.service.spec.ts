import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { DeleteObjectCommand } from '@aws-sdk/client-s3';
import { AttachmentsService } from './attachments.service';

describe('AttachmentsService MVP transfer', () => {
  const config = { get: jest.fn() };
  const prisma = { $transaction: jest.fn(), attachment: { deleteMany: jest.fn() } };
  const storage = { send: jest.fn() };
  let service: AttachmentsService;

  beforeEach(() => {
    jest.clearAllMocks();
    config.get.mockImplementation((key: string) =>
      key === 'ATTACHMENTS_ENABLED' ? 'true' :
      key === 'S3_ENDPOINT' || key === 'S3_ACCESS_KEY' || key === 'S3_SECRET_KEY'
        ? 'configured' : undefined);
    service = new AttachmentsService(prisma as never, config as never, storage as never, {} as never);
  });

  it('requires the attachment feature switch', async () => {
    config.get.mockReturnValue(undefined);
    await expect(service.createUpload(
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002', 128,
    )).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('requires private object storage configuration', async () => {
    config.get.mockImplementation((key: string) =>
      key === 'ATTACHMENTS_ENABLED' ? 'true' : undefined);
    await expect(service.createUpload(
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002', 128,
    )).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('rejects files above the 25 MiB limit before database access', async () => {
    await expect(service.createUpload(
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002', 25 * 1024 * 1024 + 1,
    )).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('claims expired upload slots before object deletion and keeps failed cleanup retryable', async () => {
    const row = { id: 'expired-id', objectKey: 'objects/expired-id' };
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([row]),
      attachment: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    prisma.$transaction.mockImplementation(async (callback: (client: any) => unknown) => callback(tx));
    storage.send.mockRejectedValue(new Error('temporary object storage failure'));

    await service.purgeExpiredUploadSlots();

    expect(tx.$queryRaw).toHaveBeenCalled();
    expect(tx.attachment.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['expired-id'] }, state: 'PENDING', expiresAt: { lte: expect.any(Date) } },
      data: { state: 'DELETING' },
    });
    expect(storage.send).toHaveBeenCalledWith(expect.any(DeleteObjectCommand));
    expect(prisma.attachment.deleteMany).not.toHaveBeenCalled();
  });

  it('removes a claimed upload slot after its object is deleted', async () => {
    const row = { id: 'expired-id', objectKey: 'objects/expired-id' };
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([row]),
      attachment: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    prisma.$transaction.mockImplementation(async (callback: (client: any) => unknown) => callback(tx));
    storage.send.mockResolvedValue({});
    prisma.attachment.deleteMany.mockResolvedValue({ count: 1 });

    await service.purgeExpiredUploadSlots();

    expect(prisma.attachment.deleteMany).toHaveBeenCalledWith({
      where: { id: 'expired-id', state: 'DELETING' },
    });
  });

});
