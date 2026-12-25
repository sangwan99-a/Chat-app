import { ServiceUnavailableException } from '@nestjs/common';
import { AttachmentsService } from './attachments.service';

describe('AttachmentsService E2EE activation gate', () => {
  const config = { get: jest.fn() };
  const prisma = {};
  let service: AttachmentsService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new AttachmentsService(prisma as never, config as never, {} as never);
  });

  it('does not enable uploads when only the storage flag is enabled', async () => {
    config.get.mockImplementation((key: string) =>
      key === 'ATTACHMENTS_ENABLED' ? 'true' : undefined);
    await expect(service.createUpload(
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002',
      128,
    )).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('does not enable uploads when E2EE is marked ready but storage is disabled', async () => {
    config.get.mockImplementation((key: string) =>
      key === 'E2EE_PRODUCTION_READY' ? 'true' : undefined);
    await expect(service.createUpload(
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002',
      128,
    )).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('requires the independent E2EE production gate in addition to storage config', async () => {
    config.get.mockImplementation((key: string) =>
      key === 'ATTACHMENTS_ENABLED' ? 'true' :
      key === 'E2EE_PRODUCTION_READY' ? 'false' : undefined);
    await expect(service.createUpload(
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002',
      128,
    )).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
  it('keeps uploads disabled even when both environment flags are set', async () => {
    config.get.mockImplementation((key: string) =>
      key === 'ATTACHMENTS_ENABLED' || key === 'E2EE_PRODUCTION_READY'
        ? 'true'
        : key === 'S3_ENDPOINT' || key === 'S3_ACCESS_KEY' || key === 'S3_SECRET_KEY'
          ? 'configured'
          : undefined);
    await expect(service.createUpload(
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002',
      128,
    )).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('keeps every attachment transfer operation disabled before touching storage or persistence', async () => {
    const guarded = new AttachmentsService(prisma as never, config as never, {} as never);
    await expect(guarded.completeUpload(
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002',
      '00000000-0000-4000-8000-000000000003',
    )).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(guarded.createDownload(
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002',
      '00000000-0000-4000-8000-000000000003',
    )).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(guarded.remove(
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002',
      '00000000-0000-4000-8000-000000000003',
    )).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

});
