# Architecture

## Product scope

Chat is a premium messaging product targeting Android, iOS, Web, Windows, macOS and Linux from one Flutter codebase. The experience will use a clean, responsive interface with light and dark themes, accessible controls and adaptive layouts.

## High-level design

- **Flutter clients** own presentation, local encrypted storage, device identity and client-side encryption.
- **NestJS API** provides authentication, user/profile, conversation, message metadata, upload authorization and administration endpoints.
- **Socket.IO gateway** delivers realtime events. PostgreSQL remains the source of truth; a transactional outbox records events in the same transaction as message/receipt changes and retries gateway publication. Sockets remain a delivery channel, not a durable per-device delivery guarantee.
- **PostgreSQL** stores accounts, devices, conversations, membership, message envelopes and delivery metadata.
- **Redis** is connected to the API and backs the global NestJS request throttle, Socket.IO cross-instance room broadcasts, multi-device presence leases and shared handshake rate limiting. Redis is required for API startup; rate limits and realtime room events are consistent across API instances.
- **MinIO (local/self-hosted)** is available as the planned S3-compatible store for encrypted media blobs. Media upload/download APIs and client-side attachment encryption are not yet implemented.
- **WebRTC calling** is a planned feature. Use a self-hosted open-source SFU only after selecting and validating a solution; no hosted LiveKit account is assumed.
- **Notifications:** Socket.IO delivers events while clients are connected; REST synchronization recovers missed messages after reconnect. Background push is not implemented, and no third-party push SDK or provider account is required.

## User profile\n\nAuthenticated users can update their display name through `PATCH /api/v1/users/me`. The API trims and validates the value (1–80 characters), scopes the write to the authenticated account, and returns only public profile fields. The Flutter conversations screen exposes this through its profile action. The conversation list supports local search across conversation titles and participant names/usernames. List previews expose only message kind and timestamp; they never inspect ciphertext or search plaintext. Email changes, avatar uploads and account recovery are not part of this endpoint.\n\n## Architecture approach

Start with a modular monolith for the API. Keep module boundaries explicit so high-load components can be extracted later. Use REST for durable commands and queries, Socket.IO for realtime delivery, and background jobs for media processing and other durable asynchronous tasks.

## Security model

End-to-end encryption is a client-side property. The server stores and routes ciphertext and public key material, not plaintext message bodies or private identity keys. Use a well-reviewed, maintained Signal Protocol implementation and its supported multi-device design. Do not implement cryptographic primitives ourselves.

Before enabling E2EE in production, implement and test:
1. Per-device identity and signed prekeys.
2. One-time prekey replenishment and authenticated key bundles.
3. Session establishment and ratcheting using the audited protocol library.
4. Safety-number / identity verification and key-change warnings.
5. Multi-device session fan-out and device revocation.
6. Encrypted attachments, backup policy and recovery UX.
7. Replay, downgrade, key-substitution and lost-device tests.

The initial repository scaffold is not yet an E2EE-secure messaging product. Do not advertise E2EE until the protocol is integrated, independently reviewed and verified end to end.

## Reliability and scale

- Persist messages before acknowledging successful send.
- Use stable message IDs and idempotency keys.
- Support reconnect with cursor-based message synchronization.
- Use transactional outbox/background delivery to avoid lost events.
- Use Redis-backed throttling and the Socket.IO Redis adapter for shared rate limits and cross-instance room broadcasts. Add presence leases, metrics, structured logs, tracing, backups and restore drills before production.
- Add metrics, structured logs, tracing, backups and restore drills before production.
## Delivery and read receipts

The Flutter thread summarizes receipts against the other active members returned with the conversation. Direct chats show Sent, Delivered or Seen; groups show recipient progress (for example, Seen by 2/5) and only say Seen by everyone when every active recipient has a read receipt. Receipts are delivery metadata only and never contain message plaintext. A departed member's stale receipt cannot inflate the current active-recipient count.
\n## Privacy controls\n\nUsers can turn off read receipts from the profile privacy settings. The API enforces this preference when persisting receipts, so a modified client cannot force new read timestamps while the preference is disabled. Delivery acknowledgements remain available; previously emitted read receipts are not retroactively erased.\n

## Presence privacy

Users can hide online status through profile privacy settings. Hidden accounts are omitted from conversation presence snapshots. When visibility is disabled while connected, the gateway sends an offline-shaped update to clear stale indicators; presence leases and server-side connectivity continue to operate normally.


## Per-conversation preferences

Each active membership can independently pin or archive a conversation, or mute notifications until a chosen expiry. Pinned conversations sort ahead of unpinned conversations for that account. These are account-scoped membership preferences, not conversation-wide changes. The API checks active membership before updating either preference. The current Flutter list exposes archive/unarchive and an eight-hour mute toggle; background push notifications are not implemented, so mute is stored as preference metadata and does not currently suppress server-side push delivery.


## Local conversation drafts

The Flutter client can save an unsent draft per conversation using the platform secure-storage facility. Draft text is scoped to the conversation and app installation, is not sent to the API, and does not sync between devices. The draft editor is deliberately separate from message sending: the secure composer remains disabled until audited Signal Protocol integration and peer/device verification are complete. Draft storage is a convenience boundary, not a claim of end-to-end encryption or a substitute for an encrypted backup.


## HTTP cache policy

All API responses carry private no-store cache headers. This applies to authenticated user data, conversation/message metadata, ciphertext envelopes and public-key bundles so browser and intermediary caches do not persist responses.


## Realtime reconnect and token renewal

The Flutter Socket.IO client disables automatic reconnect and retries with capped exponential backoff. Each new handshake asks the API client for a current access JWT; tokens nearing expiry are refreshed through the existing serialized refresh-token rotation before the socket is recreated. A transient refresh outage preserves a still-valid access token and refresh session; an expired or malformed token does not start an unauthenticated reconnect loop. Successful reconnects rejoin the active conversation, after which the thread performs cursor-based history and pinned-message reconciliation. This is transport/session recovery only and does not enable message composition or establish E2EE.


## Device-key bundle lifecycle

Key-bundle lookup filters revoked devices and revoked installations, then revalidates each candidate device inside the same transaction used to claim its one-time prekey. The conditional update locks the device row against concurrent device revocation before any prekey is consumed. A device that is no longer active receives no prekey in the response. This is a server-side race and lifecycle safeguard; signature verification, identity-key change detection, peer verification and protocol session establishment remain client-side work and are not implemented yet.


## Signed-prekey rotation

An authenticated device may rotate its signed prekey using a compare-and-swap update bound to the expected immutable identity key and prior signed-prekey ID. The API rejects stale state and inactive/revoked devices, and does not expose a silent identity-key replacement operation. Signature verification remains a client responsibility of the selected audited protocol library; identity-key changes still need an explicit re-enrolment, peer warning and verification flow before E2EE can be enabled.


## Peer identity change signals

Device listings and public key bundles expose a SHA-256 fingerprint of each identity key's canonical base64 representation. A client can compare it with a locally persisted previously observed fingerprint and surface a key-change warning. The fingerprint is not an authentication mechanism: clients must calculate it independently, keep trusted history locally, and offer out-of-band verification. A server-returned fingerprint alone cannot prevent key substitution or establish peer trust.
