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
      },
    };
    realtime = {
      publishMessage: jest.fn().mockReturnValue(true),
      publishReceipt: jest.fn().mockReturnValue(true),
      publishMessageDeleted: jest.fn().mockReturnValue(true),
      publishMessageEdited: jest.fn().mockReturnValue(true),
      publishReaction: jest.fn().mockReturnValue(true),
      publishPinned: jest.fn().mockReturnValue(true),
    };
    dispatcher = new OutboxDispatcher(prisma, realtime);
    prisma.outboxEvent.findMany.mockResolvedValue([]);
    prisma.outboxEvent.updateMany.mockResolvedValue({ count: 1 });
  });

  it('polls due, unprocessed events in creation order in bounded batches', async () => {
    await dispatcher.dispatchPending();

    expect(prisma.outboxEvent.findMany).toHaveBeenCalledWith({
      where: { processedAt: null, nextAttemptAt: { lte: expect.any(Date) } },
      orderBy: { createdAt: 'asc' },
      take: 50,
    });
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

    await dispatcher.dispatchPending();

    expect(prisma.outboxEvent.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'event-1', processedAt: null, attempts: 0, nextAttemptAt: { lte: expect.any(Date) } },
      data: { attempts: { increment: 1 }, nextAttemptAt: expect.any(Date) },
    }));
    expect(realtime.publishMessage).toHaveBeenCalledWith('conversation-1', event.payload);
    expect(prisma.outboxEvent.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { id: 'event-1', processedAt: null, attempts: 1 },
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
    expect(prisma.outboxEvent.updateMany).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['message:edited', 'publishMessageEdited'],
    ['message:deleted', 'publishMessageDeleted'],
    ['message:reaction', 'publishReaction'],
    ['message:pinned', 'publishPinned'],
    ['message:receipt', 'publishReceipt'],
  ])('dispatches %s through its matching realtime publisher', async (eventType, publisher) => {
    const event = {
      id: 'event-special',
      eventType,
      aggregateId: 'conversation-1',
      payload: { messageId: 'message-1' },
      attempts: 0,
    };
    prisma.outboxEvent.findMany.mockResolvedValue([event]);

    await dispatcher.dispatchPending();

    expect(realtime[publisher]).toHaveBeenCalledWith('conversation-1', event.payload);
    expect(prisma.outboxEvent.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { id: 'event-special', processedAt: null, attempts: 1 },
      data: { processedAt: expect.any(Date) },
    }));
  });

  it('retries when the realtime publisher reports that the server is unavailable', async () => {
    const event = {
      id: 'event-false', eventType: 'message:receipt', aggregateId: 'conversation-1', payload: {}, attempts: 0,
    };
    prisma.outboxEvent.findMany.mockResolvedValue([event]);
    realtime.publishReceipt.mockReturnValue(false);
    const before = Date.now();

    await dispatcher.dispatchPending();

    const retry = prisma.outboxEvent.updateMany.mock.calls[1][0];
    expect(retry.where).toEqual({ id: 'event-false', processedAt: null, attempts: 1 });
    expect(retry.data.nextAttemptAt.getTime()).toBeGreaterThanOrEqual(before + 29_900);
    expect(retry.data.nextAttemptAt.getTime()).toBeLessThanOrEqual(Date.now() + 30_100);
    expect(prisma.outboxEvent.updateMany).toHaveBeenCalledTimes(2);
  });

  it('does not permanently acknowledge an event type this server does not understand', async () => {
    const event = {
      id: 'event-future', eventType: 'message:future', aggregateId: 'conversation-1', payload: {}, attempts: 0,
    };
    prisma.outboxEvent.findMany.mockResolvedValue([event]);

    await dispatcher.dispatchPending();

    expect(prisma.outboxEvent.updateMany).toHaveBeenCalledTimes(2);
    expect(prisma.outboxEvent.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { id: 'event-future', processedAt: null, attempts: 1 },
      data: { nextAttemptAt: expect.any(Date) },
    }));
  });

  it.each([
    [0, 30_000],
    [1, 60_000],
    [2, 120_000],
    [6, 1_800_000],
    [12, 1_800_000],
  ])('applies bounded exponential retry delay after attempt count %i', async (attempts, delayMs) => {
    const event = {
      id: 'event-backoff', eventType: 'message:receipt', aggregateId: 'conversation-1', payload: {}, attempts,
    };
    prisma.outboxEvent.findMany.mockResolvedValue([event]);
    realtime.publishReceipt.mockImplementation(() => { throw new Error('temporary outage'); });
    const before = Date.now();

    await dispatcher.dispatchPending();

    const retry = prisma.outboxEvent.updateMany.mock.calls[1][0];
    expect(retry.data.nextAttemptAt.getTime()).toBeGreaterThanOrEqual(before + delayMs - 100);
    expect(retry.data.nextAttemptAt.getTime()).toBeLessThanOrEqual(Date.now() + delayMs + 100);
  });

  it('continues processing later events when an earlier event fails', async () => {
    const first = {
      id: 'event-fail', eventType: 'message:receipt', aggregateId: 'conversation-1', payload: {}, attempts: 0,
    };
    const second = {
      id: 'event-next', eventType: 'message:new', aggregateId: 'conversation-1', payload: { id: 'm2' }, attempts: 0,
    };
    prisma.outboxEvent.findMany.mockResolvedValue([first, second]);
    realtime.publishReceipt.mockImplementation(() => { throw new Error('temporary outage'); });

    await dispatcher.dispatchPending();

    expect(realtime.publishMessage).toHaveBeenCalledWith('conversation-1', second.payload);
    expect(prisma.outboxEvent.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { id: 'event-next', processedAt: null, attempts: 1 },
    }));
  });

  it('prevents overlapping polling in the same process', async () => {
    let release!: (events: any[]) => void;
    prisma.outboxEvent.findMany.mockReturnValue(new Promise((resolve) => { release = resolve; }));

    const firstRun = dispatcher.dispatchPending();
    const overlappingRun = dispatcher.dispatchPending();
    await overlappingRun;

    expect(prisma.outboxEvent.findMany).toHaveBeenCalledTimes(1);
    release([]);
    await firstRun;
  });

  it('fences acknowledgements to the exact lease generation', async () => {
    const event = {
      id: 'event-stale', eventType: 'message:new', aggregateId: 'conversation-1', payload: {}, attempts: 3,
    };
    prisma.outboxEvent.findMany.mockResolvedValue([event]);
    prisma.outboxEvent.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });

    await dispatcher.dispatchPending();

    expect(realtime.publishMessage).toHaveBeenCalledTimes(1);
    expect(prisma.outboxEvent.updateMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: { id: 'event-stale', processedAt: null, attempts: 4 },
      data: { processedAt: expect.any(Date) },
    }));
    expect(prisma.outboxEvent.updateMany).toHaveBeenCalledTimes(2);
  });

  it('does not acknowledge an event if the processed marker write fails', async () => {
    const event = {
      id: 'event-ack', eventType: 'message:new', aggregateId: 'conversation-1', payload: {}, attempts: 0,
    };
    prisma.outboxEvent.findMany.mockResolvedValue([event]);
    prisma.outboxEvent.updateMany.mockImplementation(async (args: any) => {
      if (args.data.processedAt) throw new Error('database unavailable');
      return { count: 1 };
    });

    await dispatcher.dispatchPending();

    expect(realtime.publishMessage).toHaveBeenCalledTimes(1);
    expect(prisma.outboxEvent.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { id: 'event-ack', processedAt: null, attempts: 1 },
      data: { nextAttemptAt: expect.any(Date) },
    }));
  });
});
