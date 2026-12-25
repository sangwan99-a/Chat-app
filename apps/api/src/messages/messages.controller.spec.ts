import { ServiceUnavailableException } from '@nestjs/common';
import { MessagesController } from './messages.controller';

describe('MessagesController encrypted send gate', () => {
  it('rejects every message submission until the reviewed E2EE pipeline is enabled', () => {
    const service = { send: jest.fn() };
    const controller = new MessagesController(service as any);

    expect(() => controller.send({
      senderDeviceId: '00000000-0000-4000-8000-000000000001',
      clientMessageId: 'plaintext_attempt_01',
      kind: 'TEXT',
      ciphertext: Buffer.from('this is plaintext').toString('base64'),
      protocolVersion: 1,
    } as any)).toThrow(ServiceUnavailableException);
    expect(service.send).not.toHaveBeenCalled();
  });
});
