import { validate } from 'class-validator';
import { SendMessageDto, UpdateMessageDto, SearchMessagesDto } from './message.dto';

describe('message DTO validation', () => {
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
  it('rejects empty and whitespace-only content', async () => {
    for (const content of ['', '   \\n\\t']) {
      const dto = valid(); dto.content = content;
      expect((await validate(dto)).map(e => e.property)).toContain('content');
    }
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
  it('rejects whitespace-only edits and search queries', async () => {
    const edit = Object.assign(new UpdateMessageDto(), { content: '   ' });
    const search = Object.assign(new SearchMessagesDto(), { query: '  ' });
    expect((await validate(edit)).map(e => e.property)).toContain('content');
    expect((await validate(search)).map(e => e.property)).toContain('query');
  });
});
