import { ServiceUnavailableException } from '@nestjs/common';
import { MessagesController } from './messages.controller';

describe('MessagesController encrypted send gate', () => {
  it('rejects every message submission until the reviewed E2EE pipeline is enabled', () => {
    const service = { send: jest.fn() };
    const controller = new MessagesController(service as any);

    expect(() => controller.send()).toThrow(ServiceUnavailableException);
    expect(service.send).not.toHaveBeenCalled();
  });
});
