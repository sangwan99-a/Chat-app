import { validate } from 'class-validator';
import { CreateAttachmentDto } from './create-attachment.dto';

describe('attachment upload DTO validation', () => {
  it('accepts positive integer sizes within the per-file limit', async () => {
    for (const sizeBytes of [1, 1024, 25 * 1024 * 1024]) {
      expect(await validate(Object.assign(new CreateAttachmentDto(), { sizeBytes }))).toHaveLength(0);
    }
  });

  it('rejects zero, negative, fractional, oversized and non-numeric sizes', async () => {
    for (const sizeBytes of [0, -1, 1.5, 25 * 1024 * 1024 + 1, '1024']) {
      expect((await validate(Object.assign(new CreateAttachmentDto(), { sizeBytes }))).map(error => error.property)).toContain('sizeBytes');
    }
  });
});
