import { OutboxDispatcher } from './outbox.dispatcher';

describe('OutboxDispatcher', () => {
  let prisma: any;
  let realtime: any;
  let dispatcher: OutboxDispatcher;

  beforeEach(() => {
    prisma = {
      outboxEvent: {
        findMany: jest.fn(),
        updateMany: jest.fn(),
        update: jest.fn(),
      },
    };
    realtime = { publishMessage: jest.fn().mockReturnValue(true), publishReceipt: jest.fn().mockReturnValue(true), publishMessageDeleted: jest.fn().mockReturnValue(true), publishReaction: jest.fn().mockReturnValue(true), publishPinned: jest.fn().mockReturnValue(true) };
    dispatcher = new OutboxDispatcher(prisma, realtime);
  });

  it('claims and publishes a pending message event before marking it processed', async () => {
    const event = {
      id: 'event-1',
      eventType: 'message:new',
      aggregateId: 'conversation-1',
      payload: { id: 'message-1', ciphertext: 'opaque' },
      attempts: 0,
    };
    prisma.outboxEvent.findMany.mockResolvedValue([event]);
    prisma.outboxEvent.updateMany.mockResolvedValue({ count: 1 });

    await dispatcher.dispatchPending();

    expect(prisma.outboxEvent.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'event-1', processedAt: null, attempts: 0, nextAttemptAt: { lte: expect.any(Date) } },
    }));
    expect(realtime.publishMessage).toHaveBeenCalledWith('conversation-1', event.payload);
    expect(prisma.outboxEvent.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'event-1' },
      data: { processedAt: expect.any(Date) },
    }));
  });

  it('does not publish an event claimed by another worker', async () => {
    prisma.outboxEvent.findMany.mockResolvedValue([{
      id: 'event-2', eventType: 'message:receipt', aggregateId: 'conversation-1', payload: {}, attempts: 1,
    }]);
    prisma.outboxEvent.updateMany.mockResolvedValue({ count: 0 });

    await dispatcher.dispatchPending();

    expect(realtime.publishReceipt).not.toHaveBeenCalled();
    expect(prisma.outboxEvent.update).not.toHaveBeenCalled();
  });

  it('backs off and leaves an event pending when publication throws', async () => {
    const event = {
      id: 'event-3', eventType: 'message:receipt', aggregateId: 'conversation-1', payload: {}, attempts: 0,
    };
    prisma.outboxEvent.findMany.mockResolvedValue([event]);
    prisma.outboxEvent.updateMany.mockResolvedValue({ count: 1 });
    realtime.publishReceipt.mockImplementation(() => { throw new Error('socket unavailable'); });

    await dispatcher.dispatchPending();

    expect(prisma.outboxEvent.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { id: 'event-3', processedAt: null },
      data: { nextAttemptAt: expect.any(Date) },
    }));
    expect(prisma.outboxEvent.update).not.toHaveBeenCalled();
  });

  it.each([
    ['message:deleted', 'publishMessageDeleted'],
    ['message:reaction', 'publishReaction'],
    ['message:pinned', 'publishPinned'],
  ])('dispatches %s through its matching realtime publisher', async (eventType, publisher) => {
    const event = {
      id: 'event-special',
      eventType,
      aggregateId: 'conversation-1',
      payload: { messageId: 'message-1' },
      attempts: 0,
    };
    prisma.outboxEvent.findMany.mockResolvedValue([event]);
    prisma.outboxEvent.updateMany.mockResolvedValue({ count: 1 });

    await dispatcher.dispatchPending();

    expect(realtime[publisher]).toHaveBeenCalledWith('conversation-1', event.payload);
    expect(prisma.outboxEvent.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'event-special' },
      data: { processedAt: expect.any(Date) },
    }));
  });
});
