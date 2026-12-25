# Chat

A premium, cross-platform messaging application targeting Android, iOS, Web, Windows, macOS and Linux.

## Product decisions

- **App name:** Chat
- **Clients:** Flutter (Android, iOS, Web, Windows, macOS, Linux)
- **Backend:** NestJS + TypeScript
- **Realtime:** Socket.IO
- **Database:** PostgreSQL + Prisma
- **Realtime scaling:** Redis-backed atomic API throttling, cross-instance Socket.IO broadcasts and multi-device online presence are implemented; readiness checks both PostgreSQL and Redis
- **History sync:** message history uses stable `(createdAt, id)` cursor pagination with 50-message pages; Flutter consumes the next cursor and hides the load-more control at the end
- **Media:** local MinIO is available in development; the encrypted attachment protocol is specified, but upload/download APIs and client encryption are not implemented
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

Implemented foundations include account authentication with rotating refresh sessions, self-service JSON account export (newest 10,000 messages in chronological order; excludes credentials/private keys; rate-limited and non-cacheable), display-name editing, read-receipt and online-status privacy controls, per-user conversation pin, archive and mute preferences, account blocking (including key-bundle discovery restrictions), and authenticated password changes (which revoke all sessions), device public-key/prekey registration, conversations, plain-text message APIs, Socket.IO events, a transactional outbox, message receipts, reactions and pinned-message synchronization. The Flutter client supports sign-in, searchable conversation lists, plain-text one-to-one/group messaging, message history, realtime delivery, reconnect synchronization, read receipts, reactions, pins and per-conversation local drafts. Background push notifications are not enabled; no external push provider is required. The shared OpenMLS Rust engine, native C ABI and WebAssembly adapter source are implemented, alongside a device-scoped secure database-key manager and an encrypted local snapshot-store prototype. The complete OpenMLS provider state is not yet durable, server-attested device credentials and peer verification are not implemented, platform libraries are not packaged, and cross-platform interoperability is unverified. The Flutter composer and API support authenticated plain-text chat for the MVP. Message content is stored server-side; E2EE is deferred to a later release. Desktop targets remain part of the product scope and require platform-specific build/release validation.

## Cost and integration policy

The project follows a zero-cost, no-new-account rule: no paid services, required external accounts, or user-supplied API keys. Local/self-hosted open-source infrastructure is preferred. See [docs/FREE-FIRST.md](docs/FREE-FIRST.md). Firebase dependencies and push-token storage have been removed; hosted services are not assumed.

## Getting started

The local setup scripts generate the missing Flutter platform runners and wait for healthy local services before migrations/tests. See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for prerequisites and local setup, and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for system design. The encrypted attachment design and its implementation gates are in [docs/ATTACHMENTS.md](docs/ATTACHMENTS.md).

## Security

Report security issues privately to the repository maintainers. Never commit secrets, signing keys, production credentials, or real user data.
