# Security baseline

## Authentication

- Passwords are hashed with Argon2id; plaintext passwords are never persisted.
- Authenticated password changes require the current password, enforce the 12–128 character policy, and revoke every active refresh session so all devices must sign in again.
- Access tokens are short-lived (15 minutes), signed with a deployment secret of at least 32 characters, and validated for issuer and audience.
- Refresh tokens are opaque 48-byte random values; only SHA-256 digests are stored. Rotation atomically consumes the presented token and inserts its replacement. A replayed token, including one that loses a concurrent rotation race, revokes the complete token family. Clients must serialize refresh attempts and treat a failed refresh as a sign-in requirement.
- Protected API routes must use the JWT guard. Never trust user IDs supplied in request bodies when an authenticated identity is available.
- Global API throttling is enabled; registration and login have stricter per-route limits. Redis-backed counters are shared across API replicas. Socket.IO handshakes are also rate-limited through Redis. Authenticated Socket.IO conversation-room joins are additionally limited to 30 per account per minute through a shared Redis counter; the gateway fails closed if that limiter is unavailable.
- Do not log passwords, access tokens, private keys, plaintext messages or decrypted attachment content.

## End-to-end encryption

- The client is the cryptographic endpoint. Private identity keys, session state and plaintext must remain on user devices.
- The API may store public identity keys, signed prekeys, one-time prekeys and opaque ciphertext envelopes only.
- Clients must authenticate signed prekeys and verify peer identity changes. Server-side storage does not make a key trustworthy by itself.
- Encrypt attachments before upload. No push provider or push-token storage is currently implemented. If background notifications are added later, payloads must never contain message text, sender plaintext, ciphertext, attachment names or key material.
- Do not claim E2EE is active until client protocol integration, multi-device behavior, key verification, recovery/revocation, and independent security review are complete.
- Key-bundle lookup checks for blocks before device discovery and again immediately before returning the assembled public bundle. A block racing with assembly suppresses the response; a one-time prekey already claimed during that race may be consumed without being disclosed.

## Mobile peer identity status

- Direct conversation screens fetch active peer device key bundles and pass each public identity key to the local trusted-peer identity store. The screen displays per-device first-seen, unchanged-unverified, verified, and key-changed states, including the current and previously observed fingerprints where applicable.
- Users are asked to compare the full fingerprint through a separate trusted channel before explicitly confirming it. A key-change warning is shown in the conversation; refreshing the bundle does not automatically accept the replacement.
- This interface is informational and does not enable message encryption, decrypt message content, or permit sending. The composer remains a local draft until the audited protocol and complete verification lifecycle are integrated.

## Device revocation

- Each active client installation may have only one active cryptographic device record. Registration checks for an existing active record inside the installation transaction and returns a conflict instead of silently creating a second identity; a PostgreSQL partial unique index provides a final concurrency guard.
- Repeating device registration is not an identity-reset mechanism. Clients must reuse the existing device record and its local key material; if that identity is lost or must be replaced, explicitly revoke the old device (or its installation) before enrolling a new identity. Peers must verify the resulting new or changed identity independently.
- Login and registration require a client installation UUID, generated with a cryptographically secure random source and stored in platform secure storage.
- Refresh-session rows are associated with a `ClientInstallation`; access JWTs include its ID. Protected REST requests and Socket.IO handshakes verify both the active session family and active installation ownership.
- `DELETE /api/v1/installations/:installationId` atomically revokes that installation and only its refresh sessions. Other installations for the same account remain active. Connected sockets re-check database state every 30 seconds.
- The installation UUID is an app-instance identifier, not hardware attestation or a cryptographic device identity. A copied identifier may be cloned; the client must keep it in secure storage and E2EE keys must later be bound to it.
- Each E2EE `Device` key-bundle record is linked to its authenticated client installation. Message submission also requires the supplied sender-device record to belong to the installation in the authenticated access token; a client cannot send through another installation's device by guessing its device ID. Key bundles are returned only for active linked installations; revoking an installation also withdraws its device records and one-time prekeys. See [DEVICE-REVOCATION.md](decisions/DEVICE-REVOCATION.md).

## User API rate limits

- Authenticated profile edits are limited to five requests per minute per client IP; privacy-setting updates and block/unblock mutations are limited to ten per minute; blocked-list reads and user searches are limited to thirty per minute. These route limits use the shared Redis-backed throttler and override the general API limit for the route.
- Rate limits are abuse controls, not a substitute for authorization, input validation, or account-level abuse monitoring.

## Device and session API rate limits

- Device registration is limited to five requests per minute per client IP. One-time-prekey uploads and device revocations are limited to ten per minute; device and installation list reads are limited to thirty per minute.
- Installation revocation is limited to five requests per minute. Public-key-bundle lookup is limited to ten requests per minute because each successful lookup can consume one one-time prekey per active target device.
- Logout is limited to ten requests per minute. Registration, login, refresh, logout, and device routes use the same shared Redis-backed throttler as other API endpoints.
- These IP-based limits reduce bursts and automated key depletion; they do not replace per-account quotas, monitoring, or abuse response.

## Conversation and messaging API rate limits

- Conversation creation is limited to ten requests per minute; conversation and pinned-message reads are limited to thirty per minute; per-user conversation preference changes are limited to thirty per minute.
- Group rename, membership changes and role changes are limited to ten requests per minute. These endpoints still enforce group role and active-membership authorization independently of throttling.
- Message submission and history pagination are limited to sixty requests per minute per client IP. Reactions are limited to sixty per minute, receipt writes to 120 per minute to accommodate delivery/read batching, message pin changes to thirty per minute, and message deletion to ten per minute.
- All limits use the shared Redis-backed NestJS throttler. They are per route and client IP, not per account or conversation; deployments behind proxies must configure trusted proxy handling correctly. Rate limits complement, but do not replace, payload limits, membership checks, authorization and abuse monitoring.

## Account data export

- `GET /api/v1/users/me/export` is authenticated and limited to two requests per minute per client IP to bound the cost of assembling large exports. Responses include `Cache-Control: private, no-store, max-age=0` and `Pragma: no-cache`; intermediaries and browsers must not cache account exports.
- Exports contain sensitive account and conversation metadata. Clients should store downloaded exports securely and delete temporary copies when no longer needed.

## User blocking and privacy

- Authenticated users can block and unblock accounts with `POST /api/v1/users/blocks/:username` and `DELETE /api/v1/users/blocks/:username`; `GET /api/v1/users/blocks` lists the caller's blocked accounts.
- User search excludes accounts blocked by the caller and accounts that have blocked the caller. Direct-conversation creation and new message submissions, reactions, and delivery/read receipts in an existing direct conversation are rejected when either participant has blocked the other. Key-bundle retrieval is also denied in either direction before any one-time prekey is consumed. Historical direct-conversation messages and existing reactions/receipts remain available; users may still remove their own reactions. Blocks do not automatically remove group memberships or suppress group messages.
- Blocking is account-level and does not reveal the block relationship to the other account through a dedicated endpoint. It does not erase messages already stored on devices or revoke other users' installations.
- Users can disable online-status visibility through `PATCH /api/v1/users/me/privacy`. The gateway omits hidden users from presence snapshots and publishes an offline-shaped update when visibility is disabled, clearing stale online indicators without disclosing whether the user is connected. This is a presence-visibility preference, not a guarantee of anonymity from network or timing analysis.

## Realtime session enforcement

- Socket connections authenticate against an active refresh-session family and installation at handshake, then revalidate that same family/installation before every conversation-room join and during the 30-second presence lease refresh. Installation revocation is also published through a dedicated Redis pub/sub channel after the database transaction commits; each API replica immediately disconnects its local sockets for that installation. Periodic database validation remains the fallback if a revocation event is missed during a Redis outage.
- Revoked, expired or database-unverifiable sessions are disconnected; a failed validation never refreshes the presence lease. This limits stale sockets after sign-out or remote installation revocation, while revocation propagation to an already-connected socket is bounded by the periodic check unless it attempts another room join sooner.

## Realtime presence privacy

- Presence snapshots and live presence updates are suppressed inside a direct conversation whenever either participant has blocked the other. The check is bidirectional and does not reveal which participant created the block.
- Group conversation presence remains unchanged by personal blocks, matching the account-blocking policy for group participation and messaging. The user's global online-status visibility preference still applies in both direct and group conversations.
- Presence filtering is a privacy feature, not a guarantee that historical presence observations, network metadata or timing information can be erased.

## Deployment requirements

- Set a unique high-entropy JWT_ACCESS_SECRET per environment and rotate it through a planned token invalidation process.
- Terminate TLS at a trusted ingress and use HTTPS/WSS only in production.
- Restrict CORS to explicit production origins.
- Use managed secrets; never commit .env files or production credentials.
- Configure Redis-backed rate limiting and monitoring before horizontal scaling.
- Run dependency, container and secret scanning in CI; maintain a vulnerability response process.

## Current limitations

The repository now includes Argon2id password hashing, short-lived access JWTs, rotating opaque refresh sessions, authenticated device registration and public prekey-bundle retrieval, ciphertext-envelope message APIs, receipt handling, a transactional outbox and authenticated Socket.IO conversation rooms. These are infrastructure capabilities, not proof that the client is performing encryption. The API does not verify signed-prekey signatures or prove that submitted base64 message bodies are ciphertext. Accordingly, the authenticated message-submission route returns HTTP 503 and does not persist or publish any new message until the reviewed client encryption pipeline is integrated. The underlying transport service is not exposed as a public send path by the controller. Do not remove this fail-closed gate merely to enable plaintext or arbitrary base64 submissions. Flutter device identity generation, signed-prekey verification, Signal Protocol sessions/Double Ratchet, peer identity verification, encrypted attachments, account email verification/recovery, key transparency, and independent security review remain incomplete. Production deployment hardening and monitoring, platform-specific release validation, encrypted attachment implementation and independent security review remain incomplete. This remains a development foundation, not a production security certification.

The local E2EE private-material vault supports explicit account/device-scoped deletion for device removal and account deletion. This is sequential cleanup, not an atomic transaction; failures may leave records behind and must be surfaced/retried. Ordinary sign-out must not silently delete identity/session keys.

## Conversation preferences

Pin, archive and mute state are stored on the authenticated user's membership row, never on the shared conversation. Updating preferences requires an active membership; clients cannot change another participant's settings. Pinned conversations sort first for that user. Mute is metadata only until a background notification delivery system exists.

## Account data export

- Authenticated users can request a JSON export from `GET /api/v1/users/me/export`.
- The export includes the caller's profile/settings, conversation memberships and preferences, the newest 10,000 messages from conversations they have belonged to (returned in chronological order), receipts, reactions, per-user pin/archive/mute preferences, block relationships, installation metadata and public device-key registrations.
- Message ciphertext is represented as base64 opaque bytes; the server cannot decrypt it.
- Password hashes, access tokens, refresh-token digests, server secrets, private identity keys and local session material are excluded.
- The message limit prevents unbounded responses; the response explicitly reports truncation.

## Local drafts

- Unsent conversation drafts are stored locally through the platform secure-storage plugin under conversation-scoped keys; the API never receives draft text.
- Drafts are not synchronized or backed up by the server. Clearing a draft removes its secure-storage entry on the current installation only.
- Secure-storage guarantees and platform configuration depend on the operating system/browser. Do not treat local drafts as end-to-end encrypted conversations or as recoverable backups.


## Message deletion and retained metadata

- Deleting a message atomically replaces its ciphertext with an empty tombstone, clears pin metadata, removes all delivery/read receipts and reactions for that message, and writes the realtime deletion event in the same database transaction.
- The tombstone remains in history so clients can synchronize that a message was deleted; message content and associated per-user activity metadata are not retained by the server after deletion.


## HTTP response caching

- The API applies `Cache-Control: private, no-store, max-age=0`, `Pragma: no-cache` and `Expires: 0` to every HTTP response, not only account exports. Authenticated profiles, conversation metadata, message ciphertext and key bundles must not be retained by browser or intermediary HTTP caches.


## Realtime reconnect credentials

- Socket.IO automatic reconnect is disabled in the Flutter client so reconnect attempts cannot reuse the access token captured by the first handshake.
- Every new handshake requests a fresh access JWT. When the token is within 60 seconds of expiry, the client performs the existing serialized refresh-token rotation before opening a new socket.
- Reconnect attempts use capped exponential backoff (1–30 seconds). Temporary refresh network/server failures preserve stored credentials; a still-valid access token may be used until expiry, while expired or malformed tokens are not sent.
- A successful socket connection rejoins the active conversation; the thread then reconciles missed message history and pinned state through authenticated REST queries. This does not replace server-side session/installation revocation checks.


## Key-bundle revocation race protection

- Key-bundle retrieval revalidates each candidate device inside the same database transaction that claims its one-time prekey. The conditional device update requires both the device and its parent installation to remain active.
- One-time prekey replenishment uses the same active-installation condition in its transactional device-row update, so a revoked parent installation cannot upload additional prekeys.
- The device-row write serializes key-bundle issuance against device revocation, which updates the same row and removes remaining one-time prekeys. If the device is no longer active, no one-time prekey is selected or consumed and the response contains no prekey for that device.
- After assembling candidate bundles, the API performs a second active-device/installation lookup and removes candidates revoked during assembly; it then fetches revoked-device tombstones and reads the roster revision. This narrows stale-roster exposure but is not a single database snapshot: a revocation can still commit after the final active-set check, and the monotonic revision is a change signal rather than cryptographic proof.
- This is server-side lifecycle enforcement only. It does not verify signed-prekey signatures, authenticate identity keys, or provide peer identity verification; those require the selected Signal Protocol client implementation.


## Signed-prekey rotation lifecycle

- An authenticated device can replace its current signed prekey through `POST /api/v1/devices/:deviceId/signed-prekey`. The request must include the expected identity key and current signed-prekey ID; the API uses a conditional update requiring the device and parent installation to remain active and the stored identity/key ID to match.
- The compare-and-swap update prevents stale clients from overwriting a newer signed prekey and does not provide an API for silently changing a device identity key. Identity-key replacement requires a separately designed, explicit re-enrolment and peer key-change workflow.
- The API validates encoding and payload bounds but does not cryptographically verify the signed-prekey signature. Clients must verify signatures and peer identity with the eventual audited protocol implementation; this endpoint alone does not enable E2EE.


## Peer identity continuity

- The Flutter client computes SHA-256 fingerprints locally from the exact base64 identity-key text returned by the key-bundle API; the server-provided fingerprint is informational and is not trusted as an authenticator.
- First-seen peer/device keys are unverified. The local secure-storage record is scoped by account, peer and peer device, so observations survive app restarts without conflating separate devices.
- A changed key is stored as pending while the prior fingerprint is retained. Repeated observations continue to report a key change; the client must not silently replace the prior identity.
- The user may confirm a fingerprint only after comparing it through an independent channel. A stale confirmation is rejected if the pending fingerprint has changed.
- This store is a safety-state primitive, not a complete verification UI, key-transparency system, signed-prekey verifier or E2EE implementation. The messaging composer remains disabled until the reviewed cryptographic protocol is integrated and the full peer-verification flow is shipped.


## Peer-visible device revocation history

- Each account has a monotonically increasing `deviceRosterVersion`, incremented in the same database transaction as a new device registration or a device/installation revocation that affects at least one active cryptographic device. Key-bundle responses include this revision alongside active bundles and revoked tombstones.
- The Flutter client stores the highest observed revision and a separate acknowledgement in secure storage, scoped to the signed-in account and peer. A higher revision creates a persistent review warning until the user explicitly marks that exact revision reviewed; an intervening newer revision makes a stale acknowledgement fail. A roster cannot be acknowledged while a possible rollback warning is active; the server revision must first catch up to the highest locally observed value. Missing or malformed revisions are treated as an API error rather than silently defaulting to zero. A lower revision than the highest locally observed value raises a persisted possible server/backup rollback warning; it remains visible across subsequent reads and app restarts until the server revision reaches the previous high-water mark.
- This is a durable change signal and local rollback heuristic, not a signed transparency log or cryptographic proof. A compromised server can forge or roll back the revision, and restoring an older device backup or clearing secure storage can erase local history. Identity fingerprints must still be verified independently; a roster acknowledgement never verifies a key.

- Key-bundle lookups return active public key bundles separately from a bounded roster of the latest 50 revoked device tombstones for the requested account. Tombstones contain only the device ID, optional label, locally reproducible identity-key fingerprint and revocation timestamp; revoked public keys, signed prekeys and one-time prekeys are never returned.
- The direct-chat identity panel displays revoked device identities separately from active devices. This helps distinguish a device removal/replacement from a peer with no active key registrations. The roster is refreshed when the conversation opens, when the app resumes, after a realtime reconnect, or when the user manually refreshes the identity panel; overlapping refresh requests are coalesced so a lifecycle transition cannot be silently lost. It is not a push notification or a guarantee that an offline peer has seen the revocation.
- A revoked device ID must never be re-enrolled. A replacement is a new device identity and must be independently verified. This roster is an audit hint, not cryptographic proof that the account owner initiated revocation.


## Active device inventory

- The authenticated device inventory endpoint returns only non-revoked cryptographic devices linked to a non-revoked client installation. This is defense in depth for legacy, partially migrated or inconsistent records; installation revocation also revokes its device records transactionally.


## Refresh and installation-revocation concurrency

- Refresh-token rotation touches the owning client-installation row inside the same database transaction that claims the old refresh token and creates its replacement. This serializes rotation with remote installation revocation: if revocation wins, no replacement is issued; if rotation commits first, the subsequent revocation removes the replacement session as part of its transaction.


- The authenticated device inventory omits legacy or incomplete records that lack an identity key, signed prekey, signed-prekey ID or signed-prekey signature. Nullable display labels and last-seen timestamps remain valid; the client validates that all three public-key fields are non-empty canonical base64 and independently recomputes the identity fingerprint before displaying a registration. Peer key-bundle parsing applies the same canonical-base64 checks before exposing an active device to the identity-verification UI. The mobile device-management screen displays each local account device's identity fingerprint and signed-prekey ID, and allows copying the fingerprint for out-of-band comparison; copying or displaying it does not itself verify the key.


## Device and installation route identifiers

- Device, client-installation and conversation identifiers in mutation routes are parsed as UUIDs at the HTTP boundary. Malformed identifiers are rejected before service/database work, rather than being passed into Prisma and potentially surfaced as an internal server error.


## Realtime room resource limits

- Each authenticated socket may hold at most 50 distinct conversation rooms at once. A socket already in a room may revalidate/rejoin that room at the cap, but cannot subscribe to another room until it leaves one. This bounds per-socket fan-out and memory exposure; the per-account join rate limit remains an independent control.

- The per-socket room cap also counts in-flight room joins. Capacity is reserved synchronously before asynchronous rate-limit, session and membership checks, preventing concurrent join events from racing past the cap; duplicate concurrent joins for the same room are rejected.


### Receipt lifecycle

Receipt creation must target only non-deleted messages. Message deletion purges existing receipts and reactions; receipt writes must also filter out deletion tombstones so clients cannot recreate delivery/read metadata for a deleted message.


### Block and presence synchronization

When a block is created or removed, the target user's presence is refreshed after the database change. In a direct conversation with a blocked relationship, the gateway emits an offline-shaped status to clear stale online indicators; it must not reveal the target's actual connection state. Unblocking refreshes presence again so eligible peers can receive the current state.
