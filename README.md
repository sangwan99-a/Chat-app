# Chat

A premium, cross-platform messaging application targeting Android, iOS, Web, Windows, macOS and Linux.

## Product decisions

- **App name:** Chat
- **Clients:** Flutter (Android, iOS, Web, Windows, macOS, Linux)
- **Backend:** NestJS + TypeScript
- **Realtime:** Socket.IO
- **Database:** PostgreSQL + Prisma
- **Realtime scaling:** Redis-backed atomic API throttling, cross-instance Socket.IO broadcasts and multi-device online presence are implemented; readiness checks both PostgreSQL and Redis with bounded dependency-probe timeouts
- **History sync:** message history uses stable `(createdAt, id)` cursor pagination with 50-message pages; Flutter consumes the next cursor and hides the load-more control at the end
- **Media:** private MinIO-backed file upload/download is implemented for the MVP; files are stored server-side and are not end-to-end encrypted
- **Unread state:** per-member read cursors and conversation-list unread counts are implemented independently of peer-visible read-receipt privacy
- **Calls:** planned WebRTC with a self-hosted SFU (no hosted LiveKit account)
- **Notifications:** realtime while connected; no external push provider or account required
- **Security:** first release uses standard authenticated server-side messaging over HTTPS; messages are not end-to-end encrypted. E2EE is deferred

## Repository layout

```text
apps/
  mobile/       Flutter client (Android, iOS, Web, Windows, macOS, Linux)
  api/          NestJS backend
infra/          Local development infrastructure
docs/           Architecture, security and API decisions
```

## Development status

Implemented foundations include account authentication with rotating refresh sessions, self-service JSON account export (newest 10,000 messages in chronological order; includes server-readable MVP content and non-deleted legacy opaque payloads; excludes deleted-message payload bytes, credentials and private keys; rate-limited and non-cacheable), display-name editing, read-receipt and online-status privacy controls, per-user conversation pin, archive and mute preferences, account blocking (including key-bundle discovery restrictions), and authenticated password changes (which revoke all sessions), device public-key/prekey registration, conversations, plain-text message APIs, Socket.IO events, a transactional outbox, message receipts, private unread cursors and counts, ephemeral typing indicators, reactions and pinned-message synchronization. The Flutter client supports sign-in, searchable conversation lists, plain-text one-to-one/group messaging, private MinIO file uploads/downloads, message history, realtime delivery, reconnect synchronization, read receipts, reactions, pins and per-conversation local drafts. Background push notifications are not enabled; no external push provider is required. Experimental OpenMLS Rust/WASM code remains in the repository but is not used by the MVP messaging path. It is deferred and must not be described as active encryption. The Flutter composer and API support authenticated plain-text chat for the MVP. Message content is stored server-side; E2EE is deferred to a later release. Desktop targets remain part of the product scope and require platform-specific build/release validation.

## Cost and integration policy

The project follows a zero-cost, no-new-account rule: no paid services, required external accounts, or user-supplied API keys. Local/self-hosted open-source infrastructure is preferred. See [docs/FREE-FIRST.md](docs/FREE-FIRST.md). Firebase dependencies and push-token storage have been removed; hosted services are not assumed.

## Getting started

The local setup scripts generate the missing Flutter platform runners and wait for healthy local services before migrations/tests. See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for prerequisites and local setup, [docs/DOCKER-DEPLOYMENT.md](docs/DOCKER-DEPLOYMENT.md) for the full containerized backend, and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for system design. The file-transfer setup and behavior are in [docs/ATTACHMENTS.md](docs/ATTACHMENTS.md). The current security model is documented in [docs/SECURITY.md](docs/SECURITY.md), and implementation versus release-validation status is tracked in [docs/MVP-RELEASE-CHECKLIST.md](docs/MVP-RELEASE-CHECKLIST.md).

## Privacy notice

The in-app privacy notice and [docs/PRIVACY-NOTICE.md](docs/PRIVACY-NOTICE.md) explain that message and file contents are server-readable, how private attachment storage and account exports work, and why deployments must use HTTPS. This MVP does not provide end-to-end encryption.

## Security

Report security issues privately to the repository maintainers. Never commit secrets, signing keys, production credentials, or real user data.


Message editing is supported for the sender's own server-readable text messages within 15 minutes; attachment and legacy encrypted messages are not editable.
