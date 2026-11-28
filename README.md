# Chat

A premium, cross-platform messaging application for Android, iOS, and Web.

## Product decisions

- **App name:** Chat
- **Clients:** Flutter (Android, iOS, Web)
- **Backend:** NestJS + TypeScript
- **Realtime:** Socket.IO
- **Database:** PostgreSQL + Prisma
- **Cache and presence:** Redis
- **Media:** S3-compatible object storage
- **Calls:** WebRTC through LiveKit
- **Push:** Firebase Cloud Messaging
- **Security:** End-to-end encryption designed into the messaging protocol

## Repository layout

```text
apps/
  mobile/       Flutter client (Android, iOS, Web)
  api/          NestJS backend
infra/          Local development infrastructure
docs/           Architecture, security and API decisions
```

## Development status

This repository is being initialized in phases. The first milestone establishes the monorepo, local infrastructure, API health endpoint, Flutter shell, database schema and security design. End-to-end encryption must use an audited protocol implementation; do not invent cryptographic primitives or claim E2EE until key verification and encrypted message flows are implemented and tested.

## Getting started

See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for prerequisites and local setup, and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for system design.

## Security

Report security issues privately to the repository maintainers. Never commit secrets, signing keys, production credentials, or real user data.
