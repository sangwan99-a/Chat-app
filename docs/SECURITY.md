# Security baseline (MVP)

## Security model and honest scope

Chat's MVP uses authenticated, server-readable messaging. Messages and uploaded files are stored by the server and are **not end-to-end encrypted**. TLS protects traffic in transit when the deployment is correctly configured; it does not prevent the API operator or a compromised server from accessing stored message/file content. Experimental OpenMLS and peer-identity code in this repository is deferred and is not part of the active message path.

Do not describe the MVP as E2EE, zero-knowledge, or inaccessible to the server. E2EE requires a separately reviewed client protocol, multi-device lifecycle, recovery/revocation design, attachment encryption, peer verification, and independent security review.

## Authentication and sessions

- Passwords are hashed with Argon2id; plaintext passwords are never persisted. Account registration creates the account, initial installation, and first refresh session in one database transaction, so a failed initial session setup cannot leave a partially registered account.
- Authenticated password changes require the current password, enforce the configured password policy, and revoke active refresh sessions.
- Access JWTs are short-lived (15 minutes), signed with a deployment secret of at least 32 characters, and validated for issuer and audience.
- Refresh tokens are opaque random values; only SHA-256 digests are stored. Rotation consumes the presented token and inserts its replacement transactionally. Replayed tokens revoke the token family.
- Protected API routes use the JWT guard. Authenticated identity comes from the verified token, not user IDs supplied by clients.
- Refresh sessions are associated with client installations. REST requests and Socket.IO handshakes validate active session and installation state. Users can revoke one installation or sign out all other installations while preserving the current device; these operations revoke associated refresh sessions and cryptographic device registrations/prekeys. Revocation disconnects active sockets through Redis propagation with periodic database validation as a fallback.
- Never log passwords, access/refresh tokens, private keys, message bodies, or attachment contents.

## Authorization and abuse controls

- Conversation history, message mutations, attachments, and realtime room joins require active membership.
- Group administration actions enforce role permissions.
- Direct-chat messaging and related realtime/privacy paths respect bidirectional account blocks.
- Message sends use client-generated idempotency IDs to make retries safe and reject reuse with different content.
- API routes have request throttles; Redis shares rate-limit counters across API replicas. Login attempts are additionally limited per normalized identifier and client IP over a 15-minute window, with hashed composite keys. A separate Redis block key keeps the block expiry independent from the hit-window expiry, and repeated blocked requests do not extend an active block. Socket.IO joins and typing events have additional limits and membership/session checks. Typing-start events use a shared, hashed account-level Redis counter across API replicas, in addition to a per-socket debounce; Redis failure is fail-closed.
- Request DTOs validate identifiers, message lengths, and supported message kinds. File metadata is validated before persistence.
- Rate limits are abuse controls, not a substitute for monitoring, account-level abuse response, or authorization.

## Message and attachment data

- Message content is server-readable in the MVP. The API stores new text content in its explicit content field and publishes message events through the transactional outbox.
- Message deletion clears message content and ciphertext, removes associated receipts/reactions and pin state, and leaves a tombstone so clients can synchronize deletion.
- Attachments use private MinIO/S3-compatible storage, short-lived signed URLs, active-membership checks, uploader-only deletion, a 25 MiB per-object limit, and a 500 MiB per-uploader quota.
- Upload reservations expire and abandoned pending objects are cleaned up periodically. Configure private buckets and restrict storage network access.
- The server can read uploaded file bytes. Do not place secrets or highly sensitive documents in an untrusted deployment.
- Local MinIO credentials in example environment files are development-only. Replace them and all example secrets before any shared deployment.

## Transport, deployment, and secrets

- Production deployments must terminate TLS at a trusted ingress and use HTTPS/WSS. Do not expose development HTTP endpoints to the public internet.
- Set unique high-entropy secrets per environment; never commit .env files, production credentials, signing keys, or real user data.
- Production startup requires an explicit PostgreSQL `DATABASE_URL` with a unique password of at least 32 characters; the Compose API receives `COMPOSE_DATABASE_URL`, which must use the same database credentials as the PostgreSQL service (URL-encode reserved password characters); the local Compose default (`chat_dev_password`) and common placeholder passwords are rejected before Nest opens database providers.
- Production startup also requires an authenticated Redis URL (`redis://` or `rediss://`) with a unique password of at least 32 characters. Unauthenticated local Redis defaults are development-only; keep Redis on a private network and prefer `rediss://` when traffic crosses an untrusted network.
- Restrict CORS to explicitly trusted production origins. Startup rejects wildcard/malformed origins, requires HTTPS origins in production, validates the API port, and refuses missing/example JWT secrets (including local-only secrets in production).
- API responses set no-store caching, MIME-sniffing, framing, referrer, and browser-permission protections; HSTS must be configured at the TLS ingress.
- Keep PostgreSQL, Redis, and MinIO on private networks. Expose only the API and the required client-facing signed-URL endpoint.
- Configure database backups, storage backups, monitoring, dependency/container scanning, and an incident-response process before production use.
- The included Docker Compose stack is intended for local/self-hosted setup; it is not a hardened production deployment by itself.

## Privacy and account controls

- Blocking prevents new direct messages and suppresses selected direct-chat discovery/presence paths; it does not erase previously delivered content or automatically remove shared group membership.
- Online-status visibility and read-receipt preferences are user-controlled. Private unread cursors are maintained independently of whether peer-visible read receipts are enabled.
- Account exports are authenticated, rate-limited, and marked non-cacheable. Exports include up to 10,000 server-readable messages and 10,000 attachment metadata records, plus sensitive conversation metadata. They exclude password hashes, refresh-token digests, server secrets, private object keys, and private key material. Truncation is reported in the export response.
- Local unsent drafts use the platform secure-storage integration where supported. Drafts are not synchronized to the server; platform/browser guarantees vary.

## Deferred security work

The following are not MVP guarantees and must not be represented as completed:

- End-to-end encryption for messages and files, including audited protocol integration and multi-device key management.
- Cryptographic peer identity verification, signed-prekey verification, key transparency, and recovery flows.
- Email verification, account recovery, and background push delivery.
- Independent security audit, production penetration testing, operational monitoring, and platform-specific release validation.

The repository may retain experimental OpenMLS, device-key, fingerprint, and roster code for later work. Its presence does not make the active messaging path encrypted.

## Conversation search and attachment route validation

Message search checks active membership both before the query and in the database relation filter, so a stale preflight membership result cannot expose matches after a concurrent leave. Attachment endpoints validate conversation and attachment identifiers as UUIDs before service work. Upload sizes must be positive safe integers and are capped at 25 MiB before quota reservation.


Expired upload cleanup claims reservations by moving them from PENDING to DELETING under row locks before deleting object storage. DELETING is durable and retried by later cleanup passes, preventing upload finalization from racing an object deletion and leaving a READY database record pointing at a missing object.


Account export authorization is bounded to each recorded membership interval: messages and attachment metadata are included only from the member's join time up to (but not including) their leave time. The export reads the account, membership windows, and related records from one PostgreSQL repeatable-read snapshot, preventing a concurrent leave from producing a mixed-time export. A prior membership does not expose later conversation activity.


## Production object-storage requirements

When attachments are enabled in production, configure unique non-default S3 credentials and HTTPS for both the API-to-storage endpoint and the client-visible signed-URL endpoint. The API rejects production startup when either endpoint is missing, malformed, or not HTTPS, or when the well-known local MinIO credentials are configured. Local HTTP endpoints and default MinIO credentials are development-only. If production file transfer is not configured, disable it explicitly with `ATTACHMENTS_ENABLED=false`.


## Client-side attachment transfer safeguards

The Flutter client disables HTTP redirects for signed object-storage PUT and GET requests so a redirect cannot forward selected file bytes or a signed URL to another host. Downloads are streamed and stopped once the 25 MiB per-object limit is exceeded, including when the response omits or misstates Content-Length.


## Client message retry identity

The Flutter message API accepts an optional caller-retained `clientMessageId`. A pending-message owner should persist the identifier alongside the message draft and reuse it for every retry after a timeout or uncertain response. If omitted, the API generates an ID for a single call; callers that need cross-call retry deduplication must supply and retain their own ID. IDs are constrained to the same 8–64 character safe alphabet accepted by the API.


## Pending text message retry identity

The Flutter chat thread stores a text message retry ID in platform secure storage before submitting the message. It reuses that ID after an uncertain response only while the normalized message text is unchanged, then clears the record after a confirmed response. Editing the draft produces a fresh ID, so a later message is not mistaken for a retry of the previous payload. Attachment-send retry persistence remains separate because a retry may reserve a different object-storage upload.


## Concurrent client retry metadata

Pending text-message retry identity reads, creates, and clears are serialized per conversation inside the Flutter process. This prevents two simultaneously active thread views from creating competing idempotency IDs for the same conversation and payload. Stored payload fingerprints are base64url-encoded and remain in platform secure storage; they are reversible fingerprints, not encryption, and are not intended to be treated as a cryptographic hash.


## Attachment message retry behavior

The Flutter thread retains an attachment reservation, uploaded-state marker, and stable client message ID while the thread remains open after an uncertain upload or FILE-message response. It retries an incomplete upload against the same reservation and retries a possibly committed FILE message with the same idempotency ID and exact metadata. The caption is held unchanged after message submission begins so a retry cannot accidentally reuse the key with a different payload. It does not delete the reservation after an ambiguous message-send failure, because the server may already have committed a message referencing that object. Raw attachment bytes remain in the selected file's in-memory buffer and are not copied into secure key-value storage. If the app process is terminated, the selected file must be chosen again; durable cross-restart attachment recovery is not yet implemented. If the app remains offline and the FILE message was never committed, the server-side orphan sweeper reclaims the READY object after a 24-hour grace period.


## Orphaned completed attachment cleanup

A completed READY upload that is not referenced by a committed FILE message is retained for a 24-hour grace period, then eligible for bounded cleanup. The sweeper checks the FILE-message metadata reference and claims candidates with row locks before changing them to DELETING. FILE-message creation takes a conflicting share lock on its READY attachment until the message transaction commits, preventing cleanup from racing a send. Failed object deletion leaves the durable DELETING row for a later retry. The grace period is a recovery window, not a guarantee that an offline client can resume an upload indefinitely.


## Attachment retry metadata across app restarts

The mobile client stores only attachment retry metadata in OS-backed secure storage: conversation-scoped idempotency ID, filename, byte count, SHA-256 fingerprint, caption, upload-complete state, and attachment ID only after the server confirms completion. Raw file bytes, local file paths, signed upload URLs, and storage credentials are never persisted. After restart, the user must reselect the file; the client resumes only when filename, size, and SHA-256 all match. Completed uploads can then be sent using the same attachment ID and message idempotency key. If the previous upload was incomplete or its completion response was uncertain, the client starts a fresh reservation after re-selection; the old pending/READY object is handled by expiry/orphan cleanup. This recovery is limited to the same app installation and secure-storage availability.


### Presence privacy fail-safe

When a user disables online visibility, the API broadcasts an offline-shaped presence update without first consulting Redis. This ensures a Redis outage cannot prevent the privacy change from clearing an already-visible online indicator. When visibility is enabled, presence continues to be derived from the shared Redis socket-presence registry.

- The API runtime image is pruned to production dependencies after compilation; the Prisma CLI remains a production dependency because the container applies migrations at startup. Build-only Nest/TypeScript/Jest tooling is excluded from the final image.

## Authenticated Redis in Docker Compose

The local Compose Redis service remains unauthenticated by default for developer convenience. For a self-hosted deployment, set a unique high-entropy `REDIS_PASSWORD` and set `COMPOSE_REDIS_URL` to `redis://:<same-password>@redis:6379`. Compose starts Redis with `requirepass`, checks health using `REDISCLI_AUTH`, and passes the authenticated URL to the API. The API refuses production startup if the URL is missing or unauthenticated. Keep Redis on a private network; use a TLS-enabled managed Redis endpoint (`rediss://`) when traffic crosses an untrusted network. Do not expose Redis's host port publicly.
