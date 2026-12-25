import { validate } from 'class-validator';
import { SendMessageDto } from './message.dto';

describe('SendMessageDto validation', () => {
  const valid = () => Object.assign(new SendMessageDto(), {
    clientMessageId: 'client_msg_01', kind: 'TEXT', content: 'Hello',
  });
  it('accepts a text message', async () => expect(await validate(valid())).toHaveLength(0));
  it('rejects unknown message kind values', async () => {
    const dto = valid(); dto.kind = 'VIDEO' as never;
    expect((await validate(dto)).map(e => e.property)).toContain('kind');
  });
  it('accepts a file message with JSON metadata', async () => {
    const dto = valid(); dto.kind = 'FILE'; dto.content = '{"attachmentId":"00000000-0000-4000-8000-000000000001","name":"notes.pdf"}';
    expect(await validate(dto)).toHaveLength(0);
  });
  it('rejects empty content', async () => {
    const dto = valid(); dto.content = '';
    expect((await validate(dto)).map(e => e.property)).toContain('content');
  });
  it('rejects unsupported message kinds', async () => {
    const dto = valid(); dto.kind = 'HTML' as never;
    expect((await validate(dto)).map(e => e.property)).toContain('kind');
  });
  it('rejects unsafe client message IDs', async () => {
    const dto = valid(); dto.clientMessageId = '../message';
    expect((await validate(dto)).map(e => e.property)).toContain('clientMessageId');
  });
  it('rejects content longer than 4000 characters', async () => {
    const dto = valid(); dto.content = 'x'.repeat(4001);
    expect((await validate(dto)).map(e => e.property)).toContain('content');
  });
});
