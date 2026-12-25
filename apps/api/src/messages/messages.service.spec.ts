import { Prisma } from '@prisma/client';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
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
  let service: MessagesService;

  beforeEach(() => {
    prisma = {
      membership: { findFirst: jest.fn().mockResolvedValue({
        id: 'membership-1', userId: 'peer-1', role: 'MEMBER', conversation: { type: 'DIRECT' },
      }) },
      userBlock: { findFirst: jest.fn().mockResolvedValue(null) },
      user: { findUnique: jest.fn().mockResolvedValue({ readReceiptsEnabled: true }) },
      message: { create: jest.fn(), findUnique: jest.fn().mockResolvedValue(null), findFirst: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
      reaction: { upsert: jest.fn(), deleteMany: jest.fn() },
      messageReceipt: { findUnique: jest.fn().mockResolvedValue(null), upsert: jest.fn(), deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      outboxEvent: { create: jest.fn().mockResolvedValue({}) },
      device: { findFirst: jest.fn().mockResolvedValue({ id: deviceId }) },
      conversation: { update: jest.fn().mockResolvedValue({}) },
      $queryRaw: jest.fn().mockResolvedValue([{ id: 'message-1' }]),
      $transaction: jest.fn(),
    };
    prisma.$transaction.mockImplementation((callback: (transaction: any) => unknown) => callback(prisma));
    service = new MessagesService(prisma);
  });

  it('rejects an application envelope larger than 256 KiB before database access', async () => {
    const oversized = { ...dto, ciphertext: Buffer.alloc(256 * 1024 + 1, 0x5a).toString('base64') };
    await expect(service.send(userId, 'installation-1', conversationId, oversized))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.membership.findFirst).not.toHaveBeenCalled();
    expect(prisma.device.findFirst).not.toHaveBeenCalled();
  });

  it('accepts the exact 256 KiB transport boundary during preflight validation', async () => {
    const exact = { ...dto, ciphertext: Buffer.alloc(256 * 1024, 0x5a).toString('base64') };
    // Continue far enough to prove the byte limit itself accepts the boundary.
    // The controller intentionally remains fail-closed; this service test uses
    // the dormant path only and mocks its authorization/persistence dependencies.
    prisma.membership.findFirst.mockResolvedValue({
      id: 'membership-1', userId: 'peer-1', role: 'MEMBER', conversation: { type: 'GROUP' },
    });
    prisma.message.create.mockResolvedValue({ id: 'message-at-limit' });
    await expect(service.send(userId, 'installation-1', conversationId, exact))
      .resolves.toMatchObject({ message: { id: 'message-at-limit' }, duplicate: false });
  });

  it('rejects message submissions from users outside the conversation', async () => {
    prisma.membership.findFirst.mockResolvedValue(null);

    await expect(service.send(userId, 'installation-1', conversationId, dto)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.device.findFirst).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects new messages in an existing direct conversation after either user blocks the other', async () => {
    prisma.userBlock.findFirst.mockResolvedValue({ id: 'block-1' });

    await expect(service.send(userId, 'installation-1', conversationId, dto))
      .rejects.toBeInstanceOf(ForbiddenException);

    expect(prisma.userBlock.findFirst).toHaveBeenCalledWith({
      where: { OR: [
        { blockerId: userId, blockedId: 'peer-1' },
        { blockerId: 'peer-1', blockedId: userId },
      ] },
      select: { id: true },
    });
    expect(prisma.message.findUnique).not.toHaveBeenCalled();
    expect(prisma.device.findFirst).not.toHaveBeenCalled();
  });

  it('rejects new reactions in a direct conversation after either participant blocks the other', async () => {
    prisma.userBlock.findFirst.mockResolvedValue({ id: 'block-1' });

    await expect(service.setReaction(userId, conversationId, 'message-1', { emoji: '👍' } as any))
      .rejects.toBeInstanceOf(ForbiddenException);

    expect(prisma.message.findFirst).not.toHaveBeenCalled();
    expect(prisma.reaction.upsert).not.toHaveBeenCalled();
    expect(prisma.outboxEvent.create).not.toHaveBeenCalled();
  });

  it('rejects new delivery and read receipts in a blocked direct conversation', async () => {
    prisma.userBlock.findFirst.mockResolvedValue({ id: 'block-1' });

    await expect(service.recordReceipt(userId, conversationId, 'message-1', 'read'))
      .rejects.toBeInstanceOf(ForbiddenException);

    expect(prisma.message.findFirst).not.toHaveBeenCalled();
    expect(prisma.messageReceipt.upsert).not.toHaveBeenCalled();
    expect(prisma.outboxEvent.create).not.toHaveBeenCalled();
  });

  it('rechecks a direct-chat block inside the reaction transaction', async () => {
    prisma.userBlock.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'block-created-during-reaction' });

    await expect(service.setReaction(userId, conversationId, 'message-1', { emoji: '👍' } as any))
      .rejects.toBeInstanceOf(ForbiddenException);

    expect(prisma.reaction.upsert).not.toHaveBeenCalled();
    expect(prisma.outboxEvent.create).not.toHaveBeenCalled();
  });

  it('rechecks membership inside the reaction transaction', async () => {
    prisma.$queryRaw.mockResolvedValueOnce([]);

    await expect(service.setReaction(userId, conversationId, 'message-1', { emoji: '👍' } as any))
      .rejects.toBeInstanceOf(ForbiddenException);

    expect(prisma.reaction.upsert).not.toHaveBeenCalled();
  });

  it('rechecks a direct-chat block inside the receipt transaction', async () => {
    prisma.userBlock.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'block-created-during-receipt' });

    await expect(service.recordReceipt(userId, conversationId, 'message-1', 'read'))
      .rejects.toBeInstanceOf(ForbiddenException);

    expect(prisma.messageReceipt.upsert).not.toHaveBeenCalled();
    expect(prisma.outboxEvent.create).not.toHaveBeenCalled();
  });

  it('does not apply personal blocks to group conversations', async () => {
    prisma.membership.findFirst.mockResolvedValue({
      id: 'membership-1', userId: 'peer-1', role: 'MEMBER', conversation: { type: 'GROUP' },
    });
    const saved = { id: 'group-message', conversationId, senderId: userId, senderDeviceId: deviceId,
      kind: 'TEXT', protocolVersion: 1, createdAt: new Date() };
    prisma.message.create.mockResolvedValue(saved);

    await expect(service.send(userId, 'installation-1', conversationId, dto))
      .resolves.toEqual({ message: saved, duplicate: false });
    expect(prisma.userBlock.findFirst).not.toHaveBeenCalled();
    const lockStatements = prisma.$queryRaw.mock.calls.map(([parts]: any[]) => parts.join(' '));
    expect(lockStatements[0]).toContain('"Membership"');
    expect(lockStatements[1]).toContain('"User"');
    expect(lockStatements[1]).toContain('FOR SHARE');
  });

  it('requires an active device linked to the authenticated installation', async () => {
    prisma.device.findFirst.mockResolvedValue(null);

    await expect(service.send(userId, 'installation-1', conversationId, dto)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.device.findFirst).toHaveBeenCalledWith({
      where: { id: deviceId, userId, installationId: 'installation-1', revokedAt: null },
      select: { id: true },
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects a send when membership is removed after the preflight check', async () => {
    prisma.$queryRaw.mockResolvedValueOnce([]);

    await expect(service.send(userId, 'installation-1', conversationId, dto))
      .rejects.toBeInstanceOf(ForbiddenException);

    expect(prisma.message.create).not.toHaveBeenCalled();
    expect(prisma.outboxEvent.create).not.toHaveBeenCalled();
  });

  it('rechecks direct-chat blocks inside the send transaction', async () => {
    prisma.userBlock.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'block-created-during-send' });

    await expect(service.send(userId, 'installation-1', conversationId, dto))
      .rejects.toBeInstanceOf(ForbiddenException);

    expect(prisma.userBlock.findFirst).toHaveBeenCalledTimes(2);
    expect(prisma.message.create).not.toHaveBeenCalled();
    expect(prisma.outboxEvent.create).not.toHaveBeenCalled();
  });

  it('rejects a send when the installation is revoked before the transactional recheck', async () => {
    prisma.$queryRaw
      .mockResolvedValueOnce([{ id: 'membership-1' }])
      .mockResolvedValueOnce([{ id: 'user-1' }])
      .mockResolvedValueOnce([]);

    await expect(service.send(userId, 'installation-1', conversationId, dto))
      .rejects.toBeInstanceOf(ForbiddenException);

    expect(prisma.$queryRaw).toHaveBeenCalledTimes(3);
    expect(prisma.message.create).not.toHaveBeenCalled();
    expect(prisma.outboxEvent.create).not.toHaveBeenCalled();
  });

  it('rejects a send when the device is revoked before the transactional recheck', async () => {
    prisma.$queryRaw
      .mockResolvedValueOnce([{ id: 'membership-1' }])
      .mockResolvedValueOnce([{ id: 'user-1' }])
      .mockResolvedValueOnce([{ id: 'installation-1' }])
      .mockResolvedValueOnce([]);

    await expect(service.send(userId, 'installation-1', conversationId, dto))
      .rejects.toBeInstanceOf(ForbiddenException);

    expect(prisma.$queryRaw).toHaveBeenCalledTimes(4);
    expect(prisma.message.create).not.toHaveBeenCalled();
    expect(prisma.outboxEvent.create).not.toHaveBeenCalled();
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
      message: { create: jest.fn().mockResolvedValue(saved), findUnique: jest.fn().mockResolvedValue(null) },
      conversation: { update: jest.fn().mockResolvedValue({}) },
      outboxEvent: { create: jest.fn().mockResolvedValue({}) },
      membership: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue({ userId: 'peer-1' }),
      },
      userBlock: { findFirst: jest.fn().mockResolvedValue(null) },
      $queryRaw: jest.fn().mockResolvedValue([{ id: 'locked-row' }]),
    };
    prisma.$transaction.mockImplementation((callback: (transaction: typeof tx) => unknown) => callback(tx));

    const result = await service.send(userId, 'installation-1', conversationId, dto);

    expect(result).toEqual({ message: saved, duplicate: false });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(4);
    const lockStatements = tx.$queryRaw.mock.calls.map(([parts]) => parts.join(' '));
    expect(lockStatements[0]).toContain('"Membership"');
    expect(lockStatements[1]).toContain('"User"');
    expect(lockStatements[1]).toContain('FOR SHARE');
    expect(lockStatements[2]).toContain('"ClientInstallation"');
    expect(lockStatements[3]).toContain('"Device"');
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
  });

  it('returns an existing message for an idempotent retry without republishing', async () => {
    const existing = {
      id: 'message-existing',
      conversationId,
      createdAt: new Date('2026-11-30T10:00:00.000Z'),
      kind: 'TEXT',
      senderDeviceId: dto.senderDeviceId,
      protocolVersion: dto.protocolVersion,
      ciphertext: Buffer.from(dto.ciphertext, 'base64'),
    };
    prisma.message.findUnique.mockResolvedValue(existing);

    const result = await service.send(userId, 'installation-1', conversationId, dto);

    expect(result).toEqual({ message: existing, duplicate: true });
    expect(prisma.device.findFirst).toHaveBeenCalledWith({
      where: { id: dto.senderDeviceId, userId, installationId: 'installation-1', revokedAt: null },
      select: { id: true },
    });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(4);
    expect(prisma.outboxEvent.create).not.toHaveBeenCalled();
  });


  it('does not return an idempotent retry if revocation wins after the preflight device lookup', async () => {
    prisma.message.findUnique.mockResolvedValue({
      id: 'message-existing',
      conversationId,
      createdAt: new Date('2026-11-30T10:00:00.000Z'),
      kind: dto.kind,
      senderDeviceId: dto.senderDeviceId,
      protocolVersion: dto.protocolVersion,
      ciphertext: Buffer.from(dto.ciphertext, 'base64'),
    });
    prisma.$queryRaw
      .mockResolvedValueOnce([{ id: 'membership-1' }])
      .mockResolvedValueOnce([{ id: 'user-1' }])
      .mockResolvedValueOnce([{ id: 'installation-1' }])
      .mockResolvedValueOnce([]);

    await expect(service.send(userId, 'installation-1', conversationId, dto))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.message.findUnique).not.toHaveBeenCalled();
  });

  it('does not disclose a prior message to a revoked sender device on retry', async () => {
    prisma.message.findUnique.mockResolvedValue({
      id: 'message-existing',
      conversationId,
      createdAt: new Date('2026-11-30T10:00:00.000Z'),
      kind: dto.kind,
      senderDeviceId: dto.senderDeviceId,
      protocolVersion: dto.protocolVersion,
      ciphertext: Buffer.from(dto.ciphertext, 'base64'),
    });
    prisma.device.findFirst.mockResolvedValue(null);

    await expect(service.send(userId, 'installation-1', conversationId, dto))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.device.findFirst).toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });



  it('recovers an identical message after a concurrent unique-key insert only after transactional reauthorization', async () => {
    const saved = {
      id: 'message-race-winner',
      conversationId,
      createdAt: new Date('2026-11-30T10:00:00.000Z'),
      kind: dto.kind,
      senderDeviceId: dto.senderDeviceId,
      protocolVersion: dto.protocolVersion,
      ciphertext: Buffer.from(dto.ciphertext, 'base64'),
    };
    prisma.message.findUnique.mockResolvedValueOnce(saved);
    prisma.$transaction.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError(
      'Unique constraint failed',
      { code: 'P2002', clientVersion: 'test' },
    ));

    await expect(service.send(userId, 'installation-1', conversationId, dto))
      .resolves.toEqual({ message: saved, duplicate: true });
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(4);
    const lockStatements = prisma.$queryRaw.mock.calls.map(([parts]: any[]) => parts.join(' '));
    expect(lockStatements[0]).toContain('"Membership"');
    expect(lockStatements[1]).toContain('"User"');
    expect(lockStatements[1]).toContain('FOR SHARE');
    expect(lockStatements[2]).toContain('"ClientInstallation"');
    expect(lockStatements[3]).toContain('"Device"');
  });

  it('does not recover a concurrent message after the sender device is revoked', async () => {
    const saved = {
      id: 'message-race-winner',
      conversationId,
      createdAt: new Date('2026-11-30T10:00:00.000Z'),
      kind: dto.kind,
      senderDeviceId: dto.senderDeviceId,
      protocolVersion: dto.protocolVersion,
      ciphertext: Buffer.from(dto.ciphertext, 'base64'),
    };
    prisma.message.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(saved);
    prisma.$transaction.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError(
      'Unique constraint failed',
      { code: 'P2002', clientVersion: 'test' },
    ));
    prisma.$queryRaw
      .mockResolvedValueOnce([{ id: 'membership-1' }])
      .mockResolvedValueOnce([{ id: 'user-1' }])
      .mockResolvedValueOnce([{ id: 'installation-1' }])
      .mockResolvedValueOnce([]);

    await expect(service.send(userId, 'installation-1', conversationId, dto))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.message.findUnique).not.toHaveBeenCalled();
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(4);
  });

  it('rejects reuse of a client message ID with different ciphertext', async () => {
    prisma.message.findUnique.mockResolvedValue({
      id: 'message-existing',
      conversationId,
      createdAt: new Date('2026-11-30T10:00:00.000Z'),
      kind: 'TEXT',
      senderDeviceId: dto.senderDeviceId,
      protocolVersion: dto.protocolVersion,
      ciphertext: Buffer.from('different-envelope'),
    });

    await expect(service.send(userId, 'installation-1', conversationId, dto))
      .rejects.toBeInstanceOf(ConflictException);
    expect(prisma.device.findFirst).toHaveBeenCalled();
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.outboxEvent.create).not.toHaveBeenCalled();
  });

  it('rejects reuse of a client message ID from a different sender device', async () => {
    prisma.message.findUnique.mockResolvedValue({
      id: 'message-existing',
      conversationId,
      createdAt: new Date('2026-11-30T10:00:00.000Z'),
      kind: 'TEXT',
      senderDeviceId: 'another-device',
      protocolVersion: dto.protocolVersion,
      ciphertext: Buffer.from(dto.ciphertext, 'base64'),
    });

    await expect(service.send(userId, 'installation-1', conversationId, dto))
      .rejects.toBeInstanceOf(ConflictException);
  });

  describe('deleteMessage', () => {
    it('allows only the author to delete a message', async () => {
      prisma.message.findFirst.mockResolvedValue({
        id: 'message-1', senderId: 'another-user', deletedAt: null,
      });
      await expect(service.deleteMessage(userId, conversationId, 'message-1'))
        .rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('returns not found for a message outside the conversation', async () => {
      prisma.message.findFirst.mockResolvedValue(null);
      await expect(service.deleteMessage(userId, conversationId, 'missing'))
        .rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('clears stored ciphertext and writes a realtime tombstone atomically', async () => {
      prisma.message.findFirst.mockResolvedValue({
        id: 'message-1', senderId: userId, deletedAt: null,
      });
      const tx = {
        $queryRaw: jest.fn()
          .mockResolvedValueOnce([{ id: 'membership-1' }])
          .mockResolvedValueOnce([{ id: 'message-1' }]),
        message: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
        messageReceipt: { deleteMany: jest.fn().mockResolvedValue({ count: 2 }) },
        reaction: { deleteMany: jest.fn().mockResolvedValue({ count: 3 }) },
        outboxEvent: { create: jest.fn().mockResolvedValue({}) },
      };
      prisma.$transaction.mockImplementation((callback: (transaction: typeof tx) => unknown) => callback(tx));

      const result = await service.deleteMessage(userId, conversationId, 'message-1');

      expect(result).toEqual({
        deleted: true, messageId: 'message-1', deletedAt: expect.any(Date),
      });
      expect(tx.message.updateMany).toHaveBeenCalledWith({
        where: { id: 'message-1', conversationId, senderId: userId, deletedAt: null },
        data: { deletedAt: expect.any(Date), ciphertext: Buffer.alloc(0), pinnedAt: null, pinnedById: null },
      });
      expect(tx.messageReceipt.deleteMany).toHaveBeenCalledWith({
        where: { messageId: 'message-1' },
      });
      expect(tx.reaction.deleteMany).toHaveBeenCalledWith({
        where: { messageId: 'message-1' },
      });
      expect(tx.outboxEvent.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({
          eventType: 'message:deleted',
          aggregateId: conversationId,
          payload: expect.objectContaining({ id: 'message-1', conversationId, senderId: userId }),
        }),
      }));
    });


    it('rechecks active membership under lock before deleting', async () => {
      prisma.message.findFirst.mockResolvedValue({
        id: 'message-1', senderId: userId, deletedAt: null,
      });
      const tx = {
        $queryRaw: jest.fn().mockResolvedValueOnce([]),
        message: { updateMany: jest.fn() },
        messageReceipt: { deleteMany: jest.fn() },
        reaction: { deleteMany: jest.fn() },
        outboxEvent: { create: jest.fn() },
      };
      prisma.$transaction.mockImplementation((callback: (transaction: typeof tx) => unknown) => callback(tx));

      await expect(service.deleteMessage(userId, conversationId, 'message-1'))
        .rejects.toBeInstanceOf(ForbiddenException);
      expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
      expect(tx.message.updateMany).not.toHaveBeenCalled();
      expect(tx.outboxEvent.create).not.toHaveBeenCalled();
    });

    it('does not tombstone a message if its locked row is already gone or deleted', async () => {
      prisma.message.findFirst.mockResolvedValue({
        id: 'message-1', senderId: userId, deletedAt: null,
      });
      const tx = {
        $queryRaw: jest.fn()
          .mockResolvedValueOnce([{ id: 'membership-1' }])
          .mockResolvedValueOnce([]),
        message: { updateMany: jest.fn() },
        messageReceipt: { deleteMany: jest.fn() },
        reaction: { deleteMany: jest.fn() },
        outboxEvent: { create: jest.fn() },
      };
      prisma.$transaction.mockImplementation((callback: (transaction: typeof tx) => unknown) => callback(tx));
      prisma.message.findUnique.mockResolvedValue({ deletedAt: new Date('2026-12-25T00:00:00.000Z') });

      await expect(service.deleteMessage(userId, conversationId, 'message-1'))
        .resolves.toMatchObject({ deleted: true });
      expect(tx.message.updateMany).not.toHaveBeenCalled();
      expect(tx.outboxEvent.create).not.toHaveBeenCalled();
    });

    it('makes repeated deletion idempotent without publishing another event', async () => {
      const deletedAt = new Date('2026-12-02T10:00:00.000Z');
      prisma.message.findFirst.mockResolvedValue({
        id: 'message-1', senderId: userId, deletedAt,
      });

      await expect(service.deleteMessage(userId, conversationId, 'message-1'))
        .resolves.toEqual({ deleted: true, messageId: 'message-1', deletedAt });
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  describe('message reactions', () => {
    it('upserts one reaction per account and emits an outbox event', async () => {
      prisma.message.findFirst.mockResolvedValue({ id: 'message-1' });
      const reaction = { id: 'reaction-1', messageId: 'message-1', userId, emoji: '👍', createdAt: new Date() };
      prisma.reaction.upsert.mockResolvedValue(reaction);
      await expect(service.setReaction(userId, conversationId, 'message-1', { emoji: '👍' })).resolves.toEqual({ reaction });
      expect(prisma.reaction.upsert).toHaveBeenCalledWith(expect.objectContaining({
        where: { messageId_userId: { messageId: 'message-1', userId } },
        create: { messageId: 'message-1', userId, emoji: '👍' }, update: { emoji: '👍' },
      }));
      expect(prisma.outboxEvent.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ eventType: 'message:reaction', aggregateId: conversationId, payload: expect.objectContaining({ action: 'added', emoji: '👍' }) }),
      }));
    });
    it('does not recreate a reaction if message deletion wins the row lock', async () => {
      prisma.message.findFirst.mockResolvedValue({ id: 'message-1' });
      prisma.$queryRaw
        .mockResolvedValueOnce([{ id: 'membership-1' }])
        .mockResolvedValueOnce([{ id: 'peer-1' }])
        .mockResolvedValueOnce([]);
      await expect(service.setReaction(userId, conversationId, 'message-1', { emoji: '👍' }))
        .rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(3);
      expect(prisma.reaction.upsert).not.toHaveBeenCalled();
      expect(prisma.outboxEvent.create).not.toHaveBeenCalled();
    });
    it('rejects reactions to missing or deleted messages', async () => {
      prisma.message.findFirst.mockResolvedValue(null);
      await expect(service.setReaction(userId, conversationId, 'missing', { emoji: '❤️' })).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.reaction.upsert).not.toHaveBeenCalled();
    });
    it('removes the current account reaction and publishes the change', async () => {
      prisma.message.findFirst.mockResolvedValue({ id: 'message-1' });
      prisma.reaction.deleteMany.mockResolvedValue({ count: 1 });
      await expect(service.removeReaction(userId, conversationId, 'message-1')).resolves.toEqual({ removed: true });
      expect(prisma.reaction.deleteMany).toHaveBeenCalledWith({ where: { messageId: 'message-1', userId } });
      expect(prisma.outboxEvent.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ eventType: 'message:reaction', payload: expect.objectContaining({ action: 'removed' }) }),
      }));
    });
    it('does not publish when no reaction existed', async () => {
      prisma.message.findFirst.mockResolvedValue({ id: 'message-1' });
      prisma.reaction.deleteMany.mockResolvedValue({ count: 0 });
      await expect(service.removeReaction(userId, conversationId, 'message-1')).resolves.toEqual({ removed: false });
      expect(prisma.outboxEvent.create).not.toHaveBeenCalled();
    });
  });

  describe('message pinning', () => {
    it('allows direct-conversation members to pin and emits a transactional outbox event', async () => {
      prisma.message.findFirst.mockResolvedValue({ id: 'message-1', pinnedAt: null, pinnedById: null });
      prisma.message.updateMany.mockResolvedValue({ count: 1 });
      const result = await service.setPinned(userId, conversationId, 'message-1', true);
      expect(result).toMatchObject({ pinned: true, messageId: 'message-1', pinnedAt: expect.any(Date), pinnedById: userId });
      expect(prisma.message.updateMany).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: 'message-1', conversationId, deletedAt: null, pinnedAt: null },
        data: { pinnedAt: expect.any(Date), pinnedById: userId },
      }));
      expect(prisma.outboxEvent.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ eventType: 'message:pinned', aggregateId: conversationId,
          payload: expect.objectContaining({ messageId: 'message-1', pinned: true, pinnedById: userId }) }),
      }));
    });
    it('restricts group pinning to owners and admins', async () => {
      prisma.membership.findFirst.mockResolvedValue({ id: 'membership-1', role: 'MEMBER', conversation: { type: 'GROUP' } });
      await expect(service.setPinned(userId, conversationId, 'message-1', true)).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.message.findFirst).not.toHaveBeenCalled();
    });
    it('allows group admins to unpin and rejects missing or deleted messages', async () => {
      prisma.membership.findFirst.mockResolvedValue({ id: 'membership-1', role: 'ADMIN', conversation: { type: 'GROUP' } });
      prisma.$queryRaw.mockResolvedValueOnce([{ id: 'membership-1', role: 'ADMIN' }]).mockResolvedValueOnce([{ id: 'message-1' }]);
      prisma.message.findFirst.mockResolvedValue({ id: 'message-1', pinnedAt: new Date(), pinnedById: userId });
      prisma.message.updateMany.mockResolvedValue({ count: 1 });
      await expect(service.setPinned(userId, conversationId, 'message-1', false)).resolves.toEqual({
        pinned: false, messageId: 'message-1', pinnedAt: null, pinnedById: null,
      });
      prisma.message.findFirst.mockResolvedValue(null);
      await expect(service.setPinned(userId, conversationId, 'missing', true)).rejects.toBeInstanceOf(NotFoundException);
    });
    it('revalidates active membership under lock before pinning', async () => {
      prisma.message.findFirst.mockResolvedValue({ id: 'message-1', pinnedAt: null, pinnedById: null });
      prisma.$queryRaw.mockResolvedValueOnce([]);

      await expect(service.setPinned(userId, conversationId, 'message-1', true))
        .rejects.toBeInstanceOf(ForbiddenException);

      expect(prisma.message.updateMany).not.toHaveBeenCalled();
      expect(prisma.outboxEvent.create).not.toHaveBeenCalled();
    });
    it('revalidates group manager role under lock before pinning', async () => {
      prisma.membership.findFirst.mockResolvedValue({ id: 'membership-1', role: 'ADMIN', conversation: { type: 'GROUP' } });
      prisma.message.findFirst.mockResolvedValue({ id: 'message-1', pinnedAt: null, pinnedById: null });
      prisma.$queryRaw.mockResolvedValueOnce([{ id: 'membership-1', role: 'MEMBER' }]);

      await expect(service.setPinned(userId, conversationId, 'message-1', true))
        .rejects.toBeInstanceOf(ForbiddenException);

      expect(prisma.message.updateMany).not.toHaveBeenCalled();
      expect(prisma.outboxEvent.create).not.toHaveBeenCalled();
    });
    it('does not pin a message if deletion wins the transactional row lock', async () => {
      prisma.message.findFirst.mockResolvedValue({ id: 'message-1', pinnedAt: null, pinnedById: null });
      prisma.$queryRaw
        .mockResolvedValueOnce([{ id: 'membership-1', role: 'MEMBER' }])
        .mockResolvedValueOnce([]);

      await expect(service.setPinned(userId, conversationId, 'message-1', true))
        .rejects.toBeInstanceOf(NotFoundException);

      expect(prisma.message.updateMany).not.toHaveBeenCalled();
      expect(prisma.outboxEvent.create).not.toHaveBeenCalled();
    });
    it('keeps repeated pin operations idempotent', async () => {
      const pinnedAt = new Date();
      prisma.message.findFirst.mockResolvedValue({ id: 'message-1', pinnedAt, pinnedById: userId });
      await expect(service.setPinned(userId, conversationId, 'message-1', true)).resolves.toEqual({
        pinned: true, messageId: 'message-1', pinnedAt, pinnedById: userId,
      });
      expect(prisma.message.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('listPinned', () => {
    it('requires membership and returns only active pinned message metadata', async () => {
      const pinned = [{ id: 'message-1', pinnedAt: new Date(), kind: 'TEXT' }];
      prisma.message.findMany.mockResolvedValue(pinned);
      await expect(service.listPinned(userId, conversationId)).resolves.toEqual({ messages: pinned });
      expect(prisma.message.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: { conversationId, pinnedAt: { not: null }, deletedAt: null }, take: 100,
      }));
    });
    it('rejects non-members before querying pinned messages', async () => {
      prisma.membership.findFirst.mockResolvedValue(null);
      await expect(service.listPinned(userId, conversationId)).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.message.findMany).not.toHaveBeenCalled();
    });
  });

  describe('list pagination', () => {
    const makeMessage = (id: string, createdAt: Date) => ({
      id, senderId: 'sender-1', senderDeviceId: 'device-1', clientMessageId: 'client-12345',
      kind: 'TEXT', ciphertext: Buffer.from('opaque'), protocolVersion: 1,
      createdAt, editedAt: null, deletedAt: null, pinnedAt: null, pinnedById: null,
      receipts: [], reactions: [],
    });

    it('uses a stable compound cursor and fetches one extra row to determine has-more', async () => {
      const cursorDate = new Date('2026-12-01T10:00:00.000Z');
      prisma.message.findFirst.mockResolvedValue({ id: 'cursor-1', createdAt: cursorDate });
      const rows = Array.from({ length: 51 }, (_, index) =>
        makeMessage('message-' + (index + 1), new Date(cursorDate.getTime() - (index + 1) * 1000)));
      prisma.message.findMany.mockResolvedValue(rows);

      const result = await service.list(userId, conversationId, 'cursor-1');

      expect(prisma.message.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: {
          conversationId,
          OR: [
            { createdAt: { lt: cursorDate } },
            { createdAt: cursorDate, id: { lt: 'cursor-1' } },
          ],
        },
        take: 51,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }));
      expect(result.messages).toHaveLength(50);
      expect(result.messages.map((message) => message.id)).not.toContain('message-51');
      expect(result.nextCursor).toBe('message-50');
      expect(result.messages[0].ciphertext).toBe(Buffer.from('opaque').toString('base64'));
    });

    it('uses the message ID as a deterministic tie-breaker for equal timestamps', async () => {
      const cursorDate = new Date('2026-12-01T10:00:00.000Z');
      prisma.message.findFirst.mockResolvedValue({ id: '00000000-0000-4000-8000-000000000010', createdAt: cursorDate });
      prisma.message.findMany.mockResolvedValue([]);

      await service.list(userId, conversationId, '00000000-0000-4000-8000-000000000010');

      expect(prisma.message.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: {
          conversationId,
          OR: [
            { createdAt: { lt: cursorDate } },
            { createdAt: cursorDate, id: { lt: '00000000-0000-4000-8000-000000000010' } },
          ],
        },
      }));
    });

    it('keeps deletion tombstones metadata-only even if legacy rows retain content or activity', async () => {
      const deletedAt = new Date('2026-12-01T11:00:00.000Z');
      prisma.message.findMany.mockResolvedValue([{
        ...makeMessage('message-deleted', new Date('2026-12-01T10:00:00.000Z')),
        ciphertext: Buffer.from('legacy-plaintext-or-ciphertext'),
        deletedAt,
        pinnedAt: new Date('2026-12-01T10:30:00.000Z'),
        pinnedById: 'user-pin',
        receipts: [{ userId: 'reader-1', deliveredAt: new Date(), readAt: new Date() }],
        reactions: [{ id: 'reaction-1', userId: 'reader-1', emoji: '👍', createdAt: new Date() }],
      }]);

      const result = await service.list(userId, conversationId);

      expect(result.messages).toHaveLength(1);
      expect(result.messages[0]).toMatchObject({
        id: 'message-deleted',
        ciphertext: '',
        deletedAt,
        pinnedAt: null,
        pinnedById: null,
        receipts: [],
        reactions: [],
      });
    });

    it('does not advertise another page when exactly 50 messages remain', async () => {
      prisma.message.findMany.mockResolvedValue(
        Array.from({ length: 50 }, (_, index) => makeMessage('message-' + (index + 1), new Date(2026, 11, 1, 10, 0, index))),
      );

      const result = await service.list(userId, conversationId);

      expect(result.messages).toHaveLength(50);
      expect(result.nextCursor).toBeNull();
      expect(prisma.message.findFirst).not.toHaveBeenCalled();
    });

    it('rejects a cursor that does not belong to the conversation', async () => {
      prisma.message.findFirst.mockResolvedValue(null);

      await expect(service.list(userId, conversationId, 'missing-cursor'))
        .rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.message.findMany).not.toHaveBeenCalled();
    });
  });

  describe('recordReceipt', () => {
    it('requires active conversation membership', async () => {
      prisma.membership.findFirst.mockResolvedValue(null);
      await expect(service.recordReceipt(userId, conversationId, 'message-1', 'read'))
        .rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.messageReceipt.upsert).not.toHaveBeenCalled();
    });

    it('does not recreate a receipt if message deletion wins the row lock', async () => {
      prisma.message.findFirst.mockResolvedValue({ id: 'message-1', senderId: 'other-user' });
      prisma.$queryRaw.mockResolvedValue([]);
      await expect(service.recordReceipt(userId, conversationId, 'message-1', 'delivered'))
        .rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
      expect(prisma.messageReceipt.upsert).not.toHaveBeenCalled();
      expect(prisma.outboxEvent.create).not.toHaveBeenCalled();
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
    });

    it('records delivery but suppresses new read timestamps when the recipient disables read receipts', async () => {
      prisma.user.findUnique.mockResolvedValue({ readReceiptsEnabled: false });
      prisma.message.findFirst.mockResolvedValue({ id: 'message-1', senderId: 'other-user' });
      prisma.messageReceipt.upsert.mockImplementation(async (args: any) => ({
        messageId: 'message-1', userId,
        deliveredAt: args.create.deliveredAt,
        readAt: args.create.readAt ?? null,
      }));

      const result = await service.recordReceipt(userId, conversationId, 'message-1', 'read');

      expect(prisma.messageReceipt.upsert).toHaveBeenCalledWith(expect.objectContaining({
        create: { messageId: 'message-1', userId, deliveredAt: expect.any(Date) },
        update: { deliveredAt: expect.any(Date) },
      }));
      expect(result.receipt.readAt).toBeNull();
      expect(prisma.outboxEvent.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ eventType: 'message:receipt' }),
      }));
    });

    it('preserves the original delivery and read timestamps on repeated receipts', async () => {
      const firstDelivered = new Date('2026-11-30T09:00:00.000Z');
      const firstRead = new Date('2026-11-30T09:05:00.000Z');
      prisma.message.findFirst.mockResolvedValue({ id: 'message-1', senderId: 'other-user' });
      prisma.messageReceipt.findUnique.mockResolvedValue({ deliveredAt: firstDelivered, readAt: firstRead });
      prisma.messageReceipt.upsert.mockImplementation(async (args: any) => ({
        messageId: 'message-1',
        userId,
        deliveredAt: args.update.deliveredAt,
        readAt: args.update.readAt,
      }));

      await service.recordReceipt(userId, conversationId, 'message-1', 'delivered');

      expect(prisma.messageReceipt.upsert).toHaveBeenCalledWith(expect.objectContaining({
        update: { deliveredAt: firstDelivered, readAt: firstRead },
      }));
    });

    it('rejects receipts for missing or deleted messages and messages sent by the current user', async () => {
      prisma.message.findFirst.mockResolvedValue(null);
      await expect(service.recordReceipt(userId, conversationId, 'missing', 'delivered'))
        .rejects.toThrow('Message not found');

      prisma.message.findFirst.mockResolvedValue(null);
      await expect(service.recordReceipt(userId, conversationId, 'deleted-message', 'read'))
        .rejects.toThrow('Message not found');
      expect(prisma.message.findFirst).toHaveBeenLastCalledWith({
        where: { id: 'deleted-message', conversationId, deletedAt: null },
        select: { id: true, senderId: true },
      });

      prisma.message.findFirst.mockResolvedValue({ id: 'message-1', senderId: userId });
      await expect(service.recordReceipt(userId, conversationId, 'message-1', 'read'))
        .rejects.toThrow('You cannot receipt your own message');
      expect(prisma.messageReceipt.upsert).not.toHaveBeenCalled();
    });
  });
  it('rejects non-canonical Base64 ciphertext before database access', async () => {
    await expect(service.send(userId, 'installation-1', conversationId, {
      ...dto,
      ciphertext: 'YQ',
    })).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.membership.findFirst).not.toHaveBeenCalled();
    expect(prisma.message.create).not.toHaveBeenCalled();
  });

  it('rejects oversized ciphertext before database access', async () => {
    await expect(service.send(userId, 'installation-1', conversationId, {
      ...dto,
      ciphertext: Buffer.alloc(256 * 1024 + 1).toString('base64'),
    })).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.membership.findFirst).not.toHaveBeenCalled();
    expect(prisma.message.create).not.toHaveBeenCalled();
  });

  it('rejects unsupported application envelope versions before database access', async () => {
    await expect(service.send(userId, 'installation-1', conversationId, {
      ...dto,
      protocolVersion: 2,
    })).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.membership.findFirst).not.toHaveBeenCalled();
    expect(prisma.message.create).not.toHaveBeenCalled();
  });

});
