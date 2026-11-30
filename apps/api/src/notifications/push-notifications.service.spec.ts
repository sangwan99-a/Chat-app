import { generateKeyPairSync } from 'node:crypto';
import { PushNotificationsService } from './push-notifications.service';

describe('PushNotificationsService', () => {
  let prisma: any;
  let service: PushNotificationsService;
  let fetchMock: jest.SpyInstance;
  const previousCredentials = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

  beforeEach(() => {
    const { privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({
      client_email: 'chat-push@example.iam.gserviceaccount.com',
      private_key: privateKey,
      project_id: 'chat-test-project',
    });
    prisma = {
      device: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'device-1', pushToken: 'token-1' },
          { id: 'device-2', pushToken: 'token-2' },
        ]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    service = new PushNotificationsService(prisma);
    fetchMock = jest.spyOn(global, 'fetch');
  });

  afterEach(() => {
    fetchMock.mockRestore();
    if (previousCredentials === undefined) delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    else process.env.FIREBASE_SERVICE_ACCOUNT_JSON = previousCredentials;
  });

  const oauthResponse = () => ({
    ok: true,
    status: 200,
    json: async () => ({ access_token: 'google-access-token', expires_in: 3600 }),
  }) as Response;

  it('sends only content-free data and reuses the cached Google access token', async () => {
    fetchMock
      .mockResolvedValueOnce(oauthResponse())
      .mockResolvedValue({ ok: true, status: 200 } as Response);

    await service.sendMessageAlert('conversation-1', {
      messageId: 'message-1',
      recipientUserIds: ['user-2'],
    });
    await service.sendMessageAlert('conversation-2', {
      messageId: 'message-2',
      recipientUserIds: ['user-3'],
    });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    const firstSend = fetchMock.mock.calls[1];
    expect(firstSend[0]).toBe(
      'https://fcm.googleapis.com/v1/projects/chat-test-project/messages:send',
    );
    const request = firstSend[1] as RequestInit;
    const body = JSON.parse(request.body as string);
    expect(body.message.data).toEqual({
      type: 'message',
      conversationId: 'conversation-1',
      messageId: 'message-1',
    });
    expect(JSON.stringify(body)).not.toMatch(/ciphertext|plaintext|attachment|privateKey/i);
  });

  it('clears an unregistered device token without failing the whole event', async () => {
    fetchMock
      .mockResolvedValueOnce(oauthResponse())
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        text: async () => 'UNREGISTERED',
      } as Response)
      .mockResolvedValueOnce({ ok: true, status: 200 } as Response);

    await service.sendMessageAlert('conversation-1', {
      messageId: 'message-1',
      recipientUserIds: ['user-2'],
    });

    expect(prisma.device.updateMany).toHaveBeenCalledWith({
      where: { id: 'device-1', pushToken: 'token-1' },
      data: { pushToken: null, pushPlatform: null, pushTokenUpdatedAt: null },
    });
  });

  it('does not clear tokens for unrelated 404 provider errors', async () => {
    fetchMock
      .mockResolvedValueOnce(oauthResponse())
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        text: async () => '{"error":{"message":"Project not found"}}',
      } as Response);

    await expect(service.sendMessageAlert('conversation-1', {
      messageId: 'message-1',
      recipientUserIds: ['user-2'],
    })).rejects.toThrow('FCM send failed (404)');
    expect(prisma.device.updateMany).not.toHaveBeenCalled();
  });

  it('throws on transient provider failures so the outbox can retry', async () => {
    fetchMock
      .mockResolvedValueOnce(oauthResponse())
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        text: async () => 'temporarily unavailable',
      } as Response);

    await expect(service.sendMessageAlert('conversation-1', {
      messageId: 'message-1',
      recipientUserIds: ['user-2'],
    })).rejects.toThrow('FCM send failed (503)');
    expect(prisma.device.updateMany).not.toHaveBeenCalled();
  });

  it('does not call Google when there are no recipients', async () => {
    await service.sendMessageAlert('conversation-1', { recipientUserIds: [] });
    expect(prisma.device.findMany).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('retains a push event for retry when credentials are missing', async () => {
    delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

    await expect(service.sendMessageAlert('conversation-1', {
      messageId: 'message-1',
      recipientUserIds: ['user-2'],
    })).rejects.toThrow('Firebase Cloud Messaging is not configured');
    expect(prisma.device.findMany).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
