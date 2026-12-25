import { validate } from 'class-validator';
import { SendMessageDto } from './message.dto';

describe('SendMessageDto validation', () => {
  const valid = () => Object.assign(new SendMessageDto(), {
    senderDeviceId: '00000000-0000-4000-8000-000000000001',
    clientMessageId: 'client_msg_01',
    kind: 'TEXT',
    ciphertext: 'AQID',
    protocolVersion: 1,
  });
  it('accepts the version-one opaque ciphertext envelope', async () => expect(await validate(valid())).toHaveLength(0));
  it('rejects unsupported protocol versions', async () => {
    const dto = valid(); dto.protocolVersion = 2;
    expect((await validate(dto)).map(e => e.property)).toContain('protocolVersion');
  });
  it('rejects invalid message kinds', async () => {
    const dto = valid(); dto.kind = 'HTML' as never;
    expect((await validate(dto)).map(e => e.property)).toContain('kind');
  });
  it('rejects malformed sender device identifiers', async () => {
    const dto = valid(); dto.senderDeviceId = 'not-a-uuid';
    expect((await validate(dto)).map(e => e.property)).toContain('senderDeviceId');
  });
  it('rejects unsafe client message IDs', async () => {
    const dto = valid(); dto.clientMessageId = '../message';
    expect((await validate(dto)).map(e => e.property)).toContain('clientMessageId');
  });
  it('rejects non-canonical Base64 ciphertext', async () => {
    const dto = valid(); dto.ciphertext = 'AQI';
    expect((await validate(dto)).map(e => e.property)).toContain('ciphertext');
  });

  it('accepts exactly 256 KiB and rejects the next byte', async () => {
    const exact = valid();
    exact.ciphertext = Buffer.alloc(256 * 1024, 0x5a).toString('base64');
    expect(await validate(exact)).toHaveLength(0);

    const oversized = valid();
    oversized.ciphertext = Buffer.alloc(256 * 1024 + 1, 0x5a).toString('base64');
    expect((await validate(oversized)).map(e => e.property)).toContain('ciphertext');
  });
});
