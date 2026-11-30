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
  let realtime: { publishMessage: jest.Mock };
  let service: MessagesService;

  beforeEach(() => {
    prisma = {
      membership: { findFirst: jest.fn().mockResolvedValue({ id: 'membership-1' }) },
      message: { findUnique: jest.fn().mockResolvedValue(null) },
      device: { findFirst: jest.fn().mockResolvedValue({ id: deviceId }) },
      $transaction: jest.fn(),
    };
    realtime = { publishMessage: jest.fn() };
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
    expect(realtime.publishMessage).toHaveBeenCalledWith(conversationId, expect.objectContaining({
      id: 'message-1',
      ciphertext: dto.ciphertext,
      clientMessageId: dto.clientMessageId,
    }));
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
});
