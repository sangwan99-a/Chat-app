import { ForbiddenException } from '@nestjs/common';
import { MessagesService } from './messages.service';

describe('MessagesService', () => {
  const userId = 'user-1';
  const conversationId = 'conversation-1';
  const deviceId = 'device-1';
  const dto = {
    senderDeviceId: deviceId,
    clientMessageId: 'client-message-123',
    kind: 'TEXT' as const,
    ciphertext: Buffer.from('opaque-envelope').toString('base64'),
    protocolVersion: 1,
  };

  let prisma: any;
  let realtime: { publishMessage: jest.Mock; publishReceipt: jest.Mock };
  let service: MessagesService;

  beforeEach(() => {
    prisma = {
      membership: { findFirst: jest.fn().mockResolvedValue({ id: 'membership-1' }) },
      message: { findUnique: jest.fn().mockResolvedValue(null), findFirst: jest.fn() },
      messageReceipt: { upsert: jest.fn() },
      outboxEvent: { create: jest.fn().mockResolvedValue({}) },
      device: { findFirst: jest.fn().mockResolvedValue({ id: deviceId }) },
      $transaction: jest.fn(),
    };
    realtime = { publishMessage: jest.fn(), publishReceipt: jest.fn() };
    prisma.$transaction.mockImplementation((callback: (transaction: any) => unknown) => callback(prisma));
    service = new MessagesService(prisma, realtime as any);
  });

  it('rejects message submissions from users outside the conversation', async () => {
    prisma.membership.findFirst.mockResolvedValue(null);

    await expect(service.send(userId, conversationId, dto)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.device.findFirst).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('requires an active device owned by the sender', async () => {
    prisma.device.findFirst.mockResolvedValue(null);

    await expect(service.send(userId, conversationId, dto)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('stores the message and updates conversation activity in one transaction', async () => {
    const saved = {
      id: 'message-1',
      conversationId,
      senderId: userId,
      senderDeviceId: deviceId,
      kind: 'TEXT',
      protocolVersion: 1,
      createdAt: new Date('2026-11-30T10:00:00.000Z'),
    };
    const tx = {
      message: { create: jest.fn().mockResolvedValue(saved) },
      conversation: { update: jest.fn().mockResolvedValue({}) },
      outboxEvent: { create: jest.fn().mockResolvedValue({}) },
    };
    prisma.$transaction.mockImplementation((callback: (transaction: typeof tx) => unknown) => callback(tx));

    const result = await service.send(userId, conversationId, dto);

    expect(result).toEqual({ message: saved, duplicate: false });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.message.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        conversationId,
        senderId: userId,
        senderDeviceId: deviceId,
        ciphertext: Buffer.from(dto.ciphertext, 'base64'),
      }),
    }));
    expect(tx.conversation.update).toHaveBeenCalledWith({
      where: { id: conversationId },
      data: { updatedAt: expect.any(Date) },
    });
    expect(tx.outboxEvent.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        eventType: 'message:new',
        aggregateId: conversationId,
        payload: expect.objectContaining({ id: 'message-1', ciphertext: dto.ciphertext }),
      }),
    }));
    expect(realtime.publishMessage).not.toHaveBeenCalled();
  });

  it('returns an existing message for an idempotent retry without republishing', async () => {
    const existing = {
      id: 'message-existing',
      conversationId,
      createdAt: new Date('2026-11-30T10:00:00.000Z'),
      kind: 'TEXT',
    };
    prisma.message.findUnique.mockResolvedValue(existing);

    const result = await service.send(userId, conversationId, dto);

    expect(result).toEqual({ message: existing, duplicate: true });
    expect(prisma.device.findFirst).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(realtime.publishMessage).not.toHaveBeenCalled();
  });

  describe('recordReceipt', () => {
    it('requires active conversation membership', async () => {
      prisma.membership.findFirst.mockResolvedValue(null);
      await expect(service.recordReceipt(userId, conversationId, 'message-1', 'read'))
        .rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.messageReceipt.upsert).not.toHaveBeenCalled();
    });

    it('records a read receipt and never exposes message content', async () => {
      prisma.message.findFirst.mockResolvedValue({ id: 'message-1', senderId: 'other-user' });
      const receipt = {
        messageId: 'message-1',
        userId,
        deliveredAt: new Date('2026-11-30T10:00:00.000Z'),
        readAt: new Date('2026-11-30T10:00:00.000Z'),
      };
      prisma.messageReceipt.upsert.mockResolvedValue(receipt);

      const result = await service.recordReceipt(userId, conversationId, 'message-1', 'read');

      expect(result).toEqual({ receipt });
      expect(prisma.messageReceipt.upsert).toHaveBeenCalledWith(expect.objectContaining({
        where: { messageId_userId: { messageId: 'message-1', userId } },
        create: expect.objectContaining({ messageId: 'message-1', userId, readAt: expect.any(Date) }),
        update: expect.objectContaining({ deliveredAt: expect.any(Date), readAt: expect.any(Date) }),
      }));
      expect(prisma.outboxEvent.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ eventType: 'message:receipt', aggregateId: conversationId, payload: receipt }),
      }));
      expect(realtime.publishReceipt).not.toHaveBeenCalled();
    });

    it('rejects receipts for missing messages and messages sent by the current user', async () => {
      prisma.message.findFirst.mockResolvedValue(null);
      await expect(service.recordReceipt(userId, conversationId, 'missing', 'delivered'))
        .rejects.toThrow('Message not found');

      prisma.message.findFirst.mockResolvedValue({ id: 'message-1', senderId: userId });
      await expect(service.recordReceipt(userId, conversationId, 'message-1', 'read'))
        .rejects.toThrow('You cannot receipt your own message');
      expect(prisma.messageReceipt.upsert).not.toHaveBeenCalled();
    });
  });
});
