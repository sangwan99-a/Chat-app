# Chat API

NestJS API for Chat. The API is a modular monolith; PostgreSQL is the source of truth and Socket.IO is an ephemeral realtime delivery channel.

## Local development

1. Copy the root `.env.example` to `.env` and set a unique `JWT_ACCESS_SECRET` of at least 32 characters.
2. Start local infrastructure from the repository root with `docker compose up -d`.
3. From this directory run `npm install`, `npx prisma migrate deploy`, `npx prisma generate`, and `npm run start:dev`.
4. The API connects to Redis at `REDIS_URL` (default `redis://localhost:6379`) for shared request throttling and listens at `http://localhost:3000/api/v1` by default. Redis must be running before the API starts.

## Current HTTP endpoints

- `POST /auth/register` — create an account and issue access/refresh tokens.
- `POST /auth/login` — authenticate and issue access/refresh tokens.
- `POST /auth/refresh` — rotate a refresh token; the previous token is invalidated.
- `POST /auth/logout` — revoke the supplied refresh token.
- `GET /auth/me` — authenticated account profile.
- `PATCH /users/me` — update the authenticated account display name.
- `PATCH /users/me/privacy` — update read-receipt and online-status preferences.
- `GET /users/me/export` — export profile, conversation history, up to 10,000 messages and 10,000 attachment metadata records, blocks, installations, and public device-key metadata. Password hashes, refresh-token digests, private object keys, and server secrets are excluded.
- `POST /devices` — register a device with public identity key, signed prekey, signature and one-time prekeys.
- `GET /devices/me` — list the caller's active devices.
- `POST /devices/:deviceId/one-time-prekeys` — replenish up to 100 unconsumed public one-time prekeys for an active device owned by the caller; batches are limited to 100 and duplicate IDs are rejected.
- `DELETE /devices/:deviceId` — revoke one of the caller's devices.
- `GET /keys/:username` — retrieve active public device bundles; one available one-time prekey is claimed per device.
- `POST /conversations` — create a direct or group conversation by participant usernames.
- `GET /conversations` — list conversations for the caller, including `unreadCount` computed from a private per-member read cursor.
- `POST /conversations/:conversationId/messages` — send authenticated TEXT or FILE messages (up to 4,000 characters of text/metadata).
- `POST /conversations/:conversationId/attachments` — reserve a private file upload slot (enabled in the local development environment).
- `POST /conversations/:conversationId/attachments/:attachmentId/complete` — verify uploaded object size and finalize.
- `POST /conversations/:conversationId/attachments/:attachmentId/download` — issue a short-lived download URL for a READY attachment.
- `DELETE /conversations/:conversationId/attachments/:attachmentId` — delete an attachment owned by the caller.
- `GET /conversations/:conversationId/messages` — fetch readable MVP message content, 50 per page; use `before` with the last message ID for pagination.
- `POST /conversations/:conversationId/messages/:messageId/receipt` — record a recipient's `delivered` or `read` receipt; `read` also advances the private unread cursor even when peer-visible read receipts are disabled.

Protected endpoints require `Authorization: Bearer <accessToken>`. Access tokens expire after 15 minutes. Opaque refresh tokens expire after 30 days, are stored server-side only as SHA-256 hashes, and rotate on every successful refresh. Clients must store refresh tokens in platform-secure storage.

File attachment transfer is enabled when `ATTACHMENTS_ENABLED=true` and a private S3-compatible bucket is configured (`S3_ENDPOINT`, optional client-facing `S3_PUBLIC_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`). Local MinIO is provisioned by Docker Compose; see `docs/ATTACHMENTS.md`. Upload slots are limited to 25 MiB each and 500 MiB per uploader. Expired incomplete upload reservations are purged every ten minutes. Files are stored server-side and are readable by the server; they are not end-to-end encrypted.

## Health checks

- `GET /api/v1/health` is a liveness check and deliberately does not probe dependencies.
- `GET /api/v1/health/ready` is a readiness check; it requires both PostgreSQL and Redis to respond. Redis is mandatory for shared throttling, realtime coordination and installation-revocation propagation. A dependency failure returns HTTP 503 with per-dependency status and no internal error details.

## Realtime

Socket.IO namespace: `/realtime`. Authenticate with `auth: { token: accessToken }` (or an Authorization bearer header). The gateway uses the Redis adapter with dedicated publisher/subscriber connections, allowing room broadcasts across API instances. New Socket.IO handshakes are limited to 60 attempts per minute per hashed remote address. Authenticated sockets register expiring Redis presence leases; the server refreshes them every 30 seconds with a 90-second expiry. `presence:update` (`{ userId, status: 'online' | 'offline' }`) is emitted only to active shared conversation rooms. Multiple devices keep a user online until the final socket disconnects or its lease expires. Join a room by emitting `conversation:join` with `{ conversationId }`; the server checks active membership. Leave with `conversation:leave`. `conversation:typing` sends ephemeral, membership-checked typing indicators; direct-chat updates are suppressed when either participant has blocked the other, and the server automatically clears stale indicators. Persisted message sends and receipt updates are written to a PostgreSQL transactional outbox in the same transaction as their data changes. The dispatcher claims pending events, publishes `message:new` or `message:receipt` to joined members, and retries failures with backoff. Clients should still synchronize from REST message history after reconnect; Socket.IO is not a durable per-device delivery guarantee. No external push provider is configured; realtime delivery works while connected and clients synchronize message history after reconnect.

## Security boundaries

The MVP stores message text and file bytes on the server. Message content is not end-to-end encrypted and may be read by the API/database operators. Baseline protections remain enabled: password hashing, expiring access tokens, rotating refresh sessions, JWT authentication, conversation membership checks, block enforcement, input validation, request throttling and private object storage. E2EE is deferred to a later release; experimental OpenMLS endpoints are not part of the MVP message path.

## Validation and migrations

Migrations are ordered under `prisma/migrations`. Automatic GitHub Actions triggers are currently paused during MVP implementation; a push does not imply that tests or builds ran. When validation is authorized, run the API build and unit/integration tests from a clean checkout, then validate migrations against a clean PostgreSQL database. No successful build or test result is implied by this documentation.
