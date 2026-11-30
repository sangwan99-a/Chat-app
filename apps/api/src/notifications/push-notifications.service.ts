import { Injectable, Logger } from '@nestjs/common';
import { createSign } from 'node:crypto';
import { PrismaService } from '../database/prisma.service';

type ServiceAccount = { client_email: string; private_key: string; project_id: string };

@Injectable()
export class PushNotificationsService {
  private readonly logger = new Logger(PushNotificationsService.name);
  private accessToken?: string;
  private tokenExpiresAt = 0;

  constructor(private readonly prisma: PrismaService) {}

  private account(): ServiceAccount | null {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (!raw) return null;
    try {
      const value = JSON.parse(raw) as ServiceAccount;
      if (!value.client_email || !value.private_key || !value.project_id) {
        throw new Error('Firebase service account is missing required fields');
      }
      return value;
    } catch (error) {
      this.logger.error('FIREBASE_SERVICE_ACCOUNT_JSON is invalid');
      throw error;
    }
  }

  private encode(value: string): string {
    return Buffer.from(value).toString('base64url');
  }

  private async googleAccessToken(account: ServiceAccount): Promise<string> {
    if (this.accessToken && Date.now() < this.tokenExpiresAt) return this.accessToken;
    const now = Math.floor(Date.now() / 1000);
    const header = this.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claim = this.encode(JSON.stringify({
      iss: account.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    }));
    const unsigned = header + '.' + claim;
    const signer = createSign('RSA-SHA256');
    signer.update(unsigned);
    signer.end();
    const assertion = unsigned + '.' + signer.sign(account.private_key).toString('base64url');
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
    });
    if (!response.ok) throw new Error(`Google OAuth token request failed (${response.status})`);
    const body = await response.json() as { access_token?: string; expires_in?: number };
    if (!body.access_token) throw new Error('Google OAuth response did not include an access token');
    this.accessToken = body.access_token;
    this.tokenExpiresAt = Date.now() + Math.max(60, (body.expires_in ?? 3600) - 300) * 1000;
    return this.accessToken;
  }

  async sendMessageAlert(conversationId: string, payload: Record<string, unknown>) {
    const recipientIds = Array.isArray(payload.recipientUserIds)
      ? payload.recipientUserIds.filter((id): id is string => typeof id === 'string')
      : [];
    if (recipientIds.length === 0) return;
    const account = this.account();
    if (!account) {
      this.logger.warn('Push event retained for retry: Firebase credentials are not configured');
      throw new Error('Firebase Cloud Messaging is not configured');
    }
    const devices = await this.prisma.device.findMany({
      where: { userId: { in: recipientIds }, revokedAt: null, pushToken: { not: null } },
      select: { id: true, pushToken: true },
    });
    if (devices.length === 0) return;
    const accessToken = await this.googleAccessToken(account);
    const messageId = typeof payload.messageId === 'string' ? payload.messageId : '';
    const url = `https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`;
    for (const device of devices) {
      if (!device.pushToken) continue;
      const response = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: {
            token: device.pushToken,
            data: { type: 'message', conversationId, messageId },
            android: { priority: 'high' },
            apns: { headers: { 'apns-priority': '5' }, payload: { aps: { 'content-available': 1 } } },
            webpush: { headers: { Urgency: 'normal' } },
          },
        }),
      });
      if (response.ok) continue;
      const errorBody = await response.text();
      if (response.status === 404 || errorBody.includes('UNREGISTERED')) {
        await this.prisma.device.updateMany({
          where: { id: device.id, pushToken: device.pushToken },
          data: { pushToken: null, pushPlatform: null, pushTokenUpdatedAt: null },
        });
        continue;
      }
      throw new Error(`FCM send failed (${response.status})`);
    }
  }
}
