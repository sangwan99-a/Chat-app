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
});
