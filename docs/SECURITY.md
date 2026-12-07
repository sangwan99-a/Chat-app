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

## Peer identity continuity

- The Flutter client computes SHA-256 fingerprints locally from the exact base64 identity-key text returned by the key-bundle API; the server-provided fingerprint is informational and is not trusted as an authenticator.
- First-seen peer/device keys are unverified. The local secure-storage record is scoped by account, peer and peer device, so observations survive app restarts without conflating separate devices.
- A changed key is stored as pending while the prior fingerprint is retained. Repeated observations continue to report a key change; the client must not silently replace the prior identity.
- The user may confirm a fingerprint only after comparing it through an independent channel. A stale confirmation is rejected if the pending fingerprint has changed.
- This store is a safety-state primitive, not a complete verification UI, key-transparency system, signed-prekey verifier or E2EE implementation. The messaging composer remains disabled until the reviewed cryptographic protocol is integrated and the full peer-verification flow is shipped.

## Device revocation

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
- Logout is limited to ten requests per minute. Registration, login, refresh, logout, and device routes use the same shared Redis-backed throttler as other NestJS routes.
