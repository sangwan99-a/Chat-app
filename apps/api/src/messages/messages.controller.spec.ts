import { MessagesController } from './messages.controller';

describe('MessagesController', () => {
  it('passes authenticated sender and conversation to the message service', async () => {
    const service = { send: jest.fn().mockResolvedValue({ message: { id: 'message-1' }, duplicate: false }) };
    const controller = new MessagesController(service as any);
    const user = { id: 'user-1', username: 'sahil', installationId: 'installation-1' };
    const dto = { clientMessageId: 'client_msg_01', kind: 'TEXT', content: 'Hello' };
    await expect(controller.send(user, '00000000-0000-4000-8000-000000000001', dto as any))
      .resolves.toEqual({ message: { id: 'message-1' }, duplicate: false });
    expect(service.send).toHaveBeenCalledWith('user-1', '00000000-0000-4000-8000-000000000001', dto);
  });
});
