import { validate } from 'class-validator';
import { RegisterDeviceDto } from './device.dto';

describe('device DTO validation', () => {
  it('rejects whitespace-only device labels', async () => {
    const dto = Object.assign(new RegisterDeviceDto(), { deviceLabel: '   \t' });
    expect((await validate(dto)).map(error => error.property)).toContain('deviceLabel');
  });

  it('accepts omitted optional device labels', async () => {
    const dto = new RegisterDeviceDto();
    expect((await validate(dto)).map(error => error.property)).not.toContain('deviceLabel');
  });
});
