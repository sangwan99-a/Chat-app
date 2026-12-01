# Chat API

NestJS API for Chat. The API is a modular monolith; PostgreSQL is the source of truth and Socket.IO is an ephemeral realtime delivery channel.

## Local development

1. Copy the root `.env.example` to `.env` and set a unique `JWT_ACCESS_SECRET` of at least 32 characters.
2. Start local infrastructure from the repository root with `docker compose up -d`.
3. From this directory run `npm install`, `npx prisma migrate deploy`, `npx prisma generate`, and `npm run start:dev`.
4. The API listens at `http://localhost:3000/api/v1` by default.

## Current HTTP endpoints

- `POST /auth/register` — create an account and issue access/refresh tokens.
- `POST /auth/login` — authenticate and issue access/refresh tokens.
- `POST /auth/refresh` — rotate a refresh token; the previous token is invalidated.
- `POST /auth/logout` — revoke the supplied refresh token.
- `GET /auth/me` — authenticated account profile.
- `POST /devices` — register a device with public identity key, signed prekey, signature and one-time prekeys.
- `GET /devices/me` — list the caller's active devices.
- `POST /devices/:deviceId/one-time-prekeys` — replenish up to 100 unconsumed public one-time prekeys for an active device owned by the caller; batches are limited to 100 and duplicate IDs are rejected.
- `DELETE /devices/:deviceId` — revoke one of the caller's devices.
- `POST /devices/:deviceId/push-token` — register or rotate this device's FCM token and platform (ANDROID, IOS, WEB).
- `DELETE /devices/:deviceId/push-token` — clear the push token for a device.
- `GET /keys/:username` — retrieve active public device bundles; one available one-time prekey is claimed per device.
- `POST /conversations` — create a direct or group conversation by participant usernames.
- `GET /conversations` — list conversations for the caller.
- `POST /conversations/:conversationId/messages` — submit a base64-encoded ciphertext envelope only.
- `GET /conversations/:conversationId/messages` — fetch ciphertext envelopes, 50 per page; use `before` with the last message ID for pagination.
- `POST /conversations/:conversationId/messages/:messageId/receipt` — record a recipient's `delivered` or `read` receipt.

Protected endpoints require `Authorization: Bearer <accessToken>`. Access tokens expire after 15 minutes. Opaque refresh tokens expire after 30 days, are stored server-side only as SHA-256 hashes, and rotate on every successful refresh. Clients must store refresh tokens in platform-secure storage.

## Realtime

Socket.IO namespace: `/realtime`. Authenticate with `auth: { token: accessToken }` (or an Authorization bearer header). Join a room by emitting `conversation:join` with `{ conversationId }`; the server checks active membership. Leave with `conversation:leave`. Persisted message sends and receipt updates are written to a PostgreSQL transactional outbox in the same transaction as their data changes. The dispatcher claims pending events, publishes `message:new` or `message:receipt` to joined members, and retries failures with backoff. Clients should still synchronize from REST message history after reconnect; Socket.IO is not a durable per-device delivery guarantee. Message creation also queues a separate push event in the same database transaction, addressed only to the other active conversation members. The dispatcher sends data-only FCM HTTP v1 messages to their registered Android, iOS and Web device tokens. Payload fields are limited to `type`, `conversationId` and `messageId`; no message text, attachment, ciphertext or key material is sent. Invalid/unregistered tokens are cleared automatically. FCM failures remain in the outbox for retry. Configure `FIREBASE_SERVICE_ACCOUNT_JSON` with the complete Firebase service-account JSON (keep it in the deployment secret manager; never commit it). The service account project ID is read from that JSON. Enable the Firebase Cloud Messaging API and grant the service account permission to send messages. Push delivery is best-effort and platform presentation/background behavior still requires client platform configuration.

## Security boundaries

The API stores public key material and opaque ciphertext. It does not encrypt/decrypt message content and does not implement the Signal Protocol itself. Clients must verify signed prekeys and peer identities and encrypt all content and attachments before sending. Do not send plaintext or private keys to these endpoints. E2EE is not enabled until a supported, reviewed client cryptography implementation is integrated.

## CI and migrations

GitHub Actions starts PostgreSQL, applies all Prisma migrations, generates the client, builds the API and runs unit tests. Migrations are ordered under `prisma/migrations`.
