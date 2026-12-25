import { validate } from 'class-validator';
import { PublishMlsKeyPackagesDto } from '../devices/mls-key-package.dto';
import { SendMessageDto } from '../messages/message.dto';
import { PublishMlsRelayEventDto } from '../mls-relay/mls-relay.dto';
import { CreateConversationDto, AddGroupMembersDto, UpdateConversationPreferencesDto, UpdateGroupDto } from '../conversations/conversation.dto';

describe('security-sensitive request DTO boundaries', () => {
  it('rejects registration display names made only of whitespace', async () => {
    const { RegisterDto } = await import('../auth/auth.dto');
    const dto = Object.assign(new RegisterDto(), {
      installationId: '00000000-0000-4000-8000-000000000001',
      username: 'chat_user',
      displayName: '   ',
      password: 'long-enough-password',
    });
    expect((await validate(dto)).map((error) => error.property)).toContain('displayName');
  });

  it('requires canonical Base64 in MLS key-package batches', async () => {
    const dto = Object.assign(new PublishMlsKeyPackagesDto(), { keyPackages: ['AQ!D'] });
    expect((await validate(dto)).map((error) => error.property)).toContain('keyPackages');
  });

  it('requires canonical Base64 in message ciphertext', async () => {
    const dto = Object.assign(new SendMessageDto(), {
      senderDeviceId: '00000000-0000-4000-8000-000000000001',
      clientMessageId: 'message_123',
      kind: 'TEXT',
      ciphertext: 'AQ!D',
      protocolVersion: 1,
    });
    expect((await validate(dto)).map((error) => error.property)).toContain('ciphertext');
  });

  it('requires canonical Base64 in MLS control-event payloads', async () => {
    const dto = Object.assign(new PublishMlsRelayEventDto(), {
      senderDeviceId: '00000000-0000-4000-8000-000000000001',
      clientEventId: 'event_123',
      eventType: 'WELCOME',
      epoch: 0,
      payloadSha256: 'a'.repeat(64),
      payload: 'AQ!D',
    });
    expect((await validate(dto)).map((error) => error.property)).toContain('payload');
  });

  it('accepts valid participant and invitee username arrays', async () => {
    const create = Object.assign(new CreateConversationDto(), {
      type: 'DIRECT', participantUsernames: ['Alice_1'],
    });
    const add = Object.assign(new AddGroupMembersDto(), { usernames: ['Bob_2', 'carol'] });
    expect(await validate(create)).toHaveLength(0);
    expect(await validate(add)).toHaveLength(0);
  });

  it('rejects invalid usernames, case-insensitive duplicates and oversized lists', async () => {
    const invalid = Object.assign(new CreateConversationDto(), {
      type: 'DIRECT', participantUsernames: ['valid_user', 'bad username'],
    });
    const duplicate = Object.assign(new AddGroupMembersDto(), { usernames: ['Bob', 'bob'] });
    const oversized = Object.assign(new AddGroupMembersDto(), {
      usernames: Array.from({ length: 100 }, (_, index) => 'user_' + index),
    });
    expect((await validate(invalid)).map((error) => error.property)).toContain('participantUsernames');
    expect((await validate(duplicate)).map((error) => error.property)).toContain('usernames');
    expect((await validate(oversized)).map((error) => error.property)).toContain('usernames');
  });

  it('rejects whitespace-only conversation and group titles', async () => {
    const create = Object.assign(new CreateConversationDto(), {
      type: 'GROUP', title: '   ', participantUsernames: ['alice'],
    });
    const update = Object.assign(new UpdateGroupDto(), { title: ' \\t ' });
    expect((await validate(create)).map((error) => error.property)).toContain('title');
    expect((await validate(update)).map((error) => error.property)).toContain('title');
  });

  it('accepts null mute expiry to clear a mute but rejects invalid calendar dates', async () => {
    const clear = Object.assign(new UpdateConversationPreferencesDto(), { mutedUntil: null });
    const invalid = Object.assign(new UpdateConversationPreferencesDto(), { mutedUntil: '2026-99-99T25:61:00Z' });
    expect(await validate(clear)).toHaveLength(0);
    expect((await validate(invalid)).map((error) => error.property)).toContain('mutedUntil');
  });
});
