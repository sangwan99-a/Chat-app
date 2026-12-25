# MVP messaging decision: server-side plain text

Date: 2026-12-25

The first release prioritizes a working messaging product over custom end-to-end encryption.

## First-release behavior

- Messages use the authenticated API and realtime Socket.IO delivery.
- The API stores message content and can read it.
- Message history is available to active conversation members.
- Direct-message blocking and membership authorization remain enabled.
- Text messages are limited to 4,000 characters.
- New MVP messages use a dedicated nullable TEXT content column and protocolVersion 0. The legacy byte column remains for older rows; those payloads are not treated as readable plaintext.
- The product must clearly state that messages are not end-to-end encrypted.

## Deferred

OpenMLS group lifecycle, durable MLS storage, authenticated MLS credentials, cross-platform cryptographic packaging, encrypted attachments and independent cryptographic review are deferred. They are not release blockers for this MVP and must not be represented as shipped.

## Baseline protections retained

HTTPS in deployment, password hashing, session authentication, membership authorization, input validation, rate limiting, and private object storage configuration remain expected. Do not remove these baseline protections to accelerate delivery.

## Reconsideration

E2EE can be added in a later release through a separately planned migration. Do not silently change the MVP message format or claim encryption without a tested protocol implementation.
