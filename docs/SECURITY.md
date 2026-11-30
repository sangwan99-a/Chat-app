# Security baseline

## Authentication

- Passwords are hashed with Argon2id; plaintext passwords are never persisted.
- Access tokens are short-lived (15 minutes), signed with a deployment secret of at least 32 characters, and validated for issuer and audience.
- Protected API routes must use the JWT guard. Never trust user IDs supplied in request bodies when an authenticated identity is available.
- Global API throttling is enabled; registration and login have stricter per-route limits. Production deployments should use a shared Redis-backed throttling store across replicas.
- Do not log passwords, access tokens, private keys, plaintext messages or decrypted attachment content.

## End-to-end encryption

- The client is the cryptographic endpoint. Private identity keys, session state and plaintext must remain on user devices.
- The API may store public identity keys, signed prekeys, one-time prekeys and opaque ciphertext envelopes only.
- Clients must authenticate signed prekeys and verify peer identity changes. Server-side storage does not make a key trustworthy by itself.
- Encrypt attachments before upload. Push notifications must be content-free. Store provider tokens per device, clear them on sign-out/revocation, and never put message text, sender plaintext, or attachment names in notification payloads.
- Do not claim E2EE is active until client protocol integration, multi-device behavior, key verification, recovery/revocation, and independent security review are complete.

## Deployment requirements

- Set a unique high-entropy JWT_ACCESS_SECRET per environment and rotate it through a planned token invalidation process.
- Terminate TLS at a trusted ingress and use HTTPS/WSS only in production.
- Restrict CORS to explicit production origins.
- Use managed secrets; never commit .env files or production credentials.
- Configure Redis-backed rate limiting and monitoring before horizontal scaling.
- Run dependency, container and secret scanning in CI; maintain a vulnerability response process.

## Current limitations

The repository now includes Argon2id password hashing, short-lived access JWTs, rotating opaque refresh sessions, authenticated device registration and public prekey-bundle retrieval, ciphertext-envelope message APIs, receipt handling, a transactional outbox, content-free FCM sender scaffolding, and authenticated Socket.IO conversation rooms. These are infrastructure capabilities, not proof that the client is performing encryption. The API does not verify signed-prekey signatures or prove that submitted base64 message bodies are ciphertext. Flutter device identity generation, signed-prekey verification, Signal Protocol sessions/Double Ratchet, peer identity verification, encrypted attachments, account email verification/recovery, key transparency, and independent security review remain incomplete. Firebase credentials/native app configuration and production Redis-backed rate limiting are also deployment prerequisites. This remains a development foundation, not a production security certification.
