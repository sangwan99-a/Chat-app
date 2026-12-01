# Security baseline

## Authentication

- Passwords are hashed with Argon2id; plaintext passwords are never persisted.
- Access tokens are short-lived (15 minutes), signed with a deployment secret of at least 32 characters, and validated for issuer and audience.
- Protected API routes must use the JWT guard. Never trust user IDs supplied in request bodies when an authenticated identity is available.
- Global API throttling is enabled; registration and login have stricter per-route limits. Redis-backed counters are shared across API replicas. Socket.IO handshakes are also rate-limited through Redis.
- Do not log passwords, access tokens, private keys, plaintext messages or decrypted attachment content.

## End-to-end encryption

- The client is the cryptographic endpoint. Private identity keys, session state and plaintext must remain on user devices.
- The API may store public identity keys, signed prekeys, one-time prekeys and opaque ciphertext envelopes only.
- Clients must authenticate signed prekeys and verify peer identity changes. Server-side storage does not make a key trustworthy by itself.
- Encrypt attachments before upload. No push provider or push-token storage is currently implemented. If background notifications are added later, payloads must never contain message text, sender plaintext, ciphertext, attachment names or key material.
- Do not claim E2EE is active until client protocol integration, multi-device behavior, key verification, recovery/revocation, and independent security review are complete.

## Device revocation

- The current device-revoke endpoint removes a device from active key-bundle discovery and blocks later prekey replenishment. It does **not** revoke user-scoped refresh sessions, invalidate already-issued access JWTs, or disconnect existing sockets.
- Do not describe current device revocation as remote logout or complete compromise recovery. Device-bound authentication, cross-instance socket invalidation and peer identity-change handling are required before production. See [DEVICE-REVOCATION.md](decisions/DEVICE-REVOCATION.md).

## Deployment requirements

- Set a unique high-entropy JWT_ACCESS_SECRET per environment and rotate it through a planned token invalidation process.
- Terminate TLS at a trusted ingress and use HTTPS/WSS only in production.
- Restrict CORS to explicit production origins.
- Use managed secrets; never commit .env files or production credentials.
- Configure Redis-backed rate limiting and monitoring before horizontal scaling.
- Run dependency, container and secret scanning in CI; maintain a vulnerability response process.

## Current limitations

The repository now includes Argon2id password hashing, short-lived access JWTs, rotating opaque refresh sessions, authenticated device registration and public prekey-bundle retrieval, ciphertext-envelope message APIs, receipt handling, a transactional outbox and authenticated Socket.IO conversation rooms. These are infrastructure capabilities, not proof that the client is performing encryption. The API does not verify signed-prekey signatures or prove that submitted base64 message bodies are ciphertext. Flutter device identity generation, signed-prekey verification, Signal Protocol sessions/Double Ratchet, peer identity verification, encrypted attachments, account email verification/recovery, key transparency, and independent security review remain incomplete. Production deployment hardening and monitoring, platform-specific release validation, encrypted attachment implementation and independent security review remain incomplete. This remains a development foundation, not a production security certification.

The local E2EE private-material vault supports explicit account/device-scoped deletion for device removal and account deletion. This is sequential cleanup, not an atomic transaction; failures may leave records behind and must be surfaced/retried. Ordinary sign-out must not silently delete identity/session keys.
