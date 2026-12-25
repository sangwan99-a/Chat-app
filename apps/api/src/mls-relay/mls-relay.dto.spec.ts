import { validate } from 'class-validator';
import { PublishMlsRelayEventDto } from './mls-relay.dto';

describe('MLS relay DTO validation', () => {
  const valid = () => Object.assign(new PublishMlsRelayEventDto(), {
    senderDeviceId: '00000000-0000-4000-8000-000000000001',
    clientEventId: 'client_event_01',
    eventType: 'WELCOME',
    epoch: 0,
    payloadSha256: 'a'.repeat(64),
    payload: 'AQID',
  });
  it('accepts a valid Welcome event', async () => expect(await validate(valid())).toHaveLength(0));
  it('accepts a valid Commit event', async () => {
    const dto = valid(); dto.eventType = 'COMMIT';
    expect(await validate(dto)).toHaveLength(0);
  });
  it('rejects unsupported event types', async () => {
    const dto = valid(); dto.eventType = 'APPLICATION' as never;
    expect((await validate(dto)).map(e => e.property)).toContain('eventType');
  });
  it('rejects malformed device UUIDs', async () => {
    const dto = valid(); dto.senderDeviceId = 'device-1';
    expect((await validate(dto)).map(e => e.property)).toContain('senderDeviceId');
  });
  it('rejects negative and unsafe epochs', async () => {
    for (const epoch of [-1, 2_147_483_648]) {
      const dto = valid(); dto.epoch = epoch;
      expect((await validate(dto)).map(e => e.property)).toContain('epoch');
    }
  });
  it('rejects malformed digests and payload encodings', async () => {
    const digest = valid(); digest.payloadSha256 = 'not-a-digest';
    expect((await validate(digest)).map(e => e.property)).toContain('payloadSha256');
    const payload = valid(); payload.payload = 'AQI';
    expect((await validate(payload)).map(e => e.property)).toContain('payload');
  });

  it('accepts exactly 256 KiB and rejects the next byte', async () => {
    const exact = valid();
    exact.payload = Buffer.alloc(256 * 1024, 0x5a).toString('base64');
    expect(await validate(exact)).toHaveLength(0);

    const oversized = valid();
    oversized.payload = Buffer.alloc(256 * 1024 + 1, 0x5a).toString('base64');
    expect((await validate(oversized)).map(e => e.property)).toContain('payload');
  });
});
