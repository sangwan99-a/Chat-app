# Device revocation and session lifecycle

**Status: required security design; not implemented end-to-end.**

## Current behavior

The authenticated device API can register a device, list the caller's active devices, upload one-time prekeys, and mark a device revoked. Revocation removes the device from active public-key-bundle discovery and blocks subsequent one-time-prekey replenishment.

**Current conservative mitigation:** access JWTs now carry a refresh-session family ID. Protected REST requests and Socket.IO handshakes check that family against PostgreSQL. Revoking any device atomically revokes every active refresh-session family for that account. Existing sockets re-check the family every 30 seconds and disconnect when it is no longer active. Logout also revokes the whole token family, so its access tokens stop working on the next protected request.

This intentionally signs the account out on all devices because sessions are not yet cryptographically bound to individual device records. It is safer than leaving a possibly compromised session alive, but is not the final per-device experience. The Flutter app does not yet register a cryptographic device or bind its login session to one. Server-side revocation cannot erase private keys already copied from a device. The local vault's explicit cleanup is a separate client operation and is sequential, not atomic.

Do not describe the current endpoint as cryptographic key destruction or complete device compromise recovery.

## Required implementation before production

1. **Bind authentication to a device.** Replace the temporary account-wide revocation mitigation with a login/session associated with a stable registered device ID. Access tokens must carry that device ID; refresh-session records must persist it.
2. **Enforce device state on every channel.** Reject refresh and authenticated REST requests for revoked devices. Socket.IO must validate device ownership and active status at handshake and receive prompt cross-instance revocation invalidation while connected. Current account-family validation is database-backed and polls connected sockets every 30 seconds.
3. **Revoke atomically.** In one database transaction, mark the device revoked and revoke only its refresh-session families. Publish a durable outbox event after commit so every API instance can disconnect that device's sockets.
4. **Handle already-issued access tokens.** Because JWTs are otherwise stateless, enforce active-device checks on protected requests or use a revocation/version mechanism with a clearly bounded cache lifetime. A 15-minute expiry alone is not immediate revocation.
5. **Rotate peer trust.** Clients must show a visible identity-key change warning when a device is revoked/replaced, and require user verification before trusting replacement identity keys. Never silently accept a new key.
6. **Clean local material safely.** On a device's explicit local removal flow, stop crypto operations, close the encrypted session database, delete device-scoped private material, report partial cleanup failures and allow retry. Ordinary sign-out must not destroy identity keys unless the user explicitly chooses device removal.
7. **Test races and recovery.** Cover concurrent refresh/revocation, socket reconnect after revocation, multi-device account behavior, offline clients, partial local deletion, key changes, backup/restore and account deletion.

## Zero-account constraint

Implement this with the existing PostgreSQL, Redis, NestJS and Socket.IO stack. Do not introduce a hosted identity provider, push vendor, paid revocation service, or new API-key requirement.

## Acceptance criteria

- Revoked devices cannot refresh tokens, call protected APIs, join conversation rooms or retrieve public key bundles.
- Existing sockets for the revoked device are disconnected promptly across API replicas.
- Other devices belonging to the same account remain active.
- Peer clients are informed of the identity-key change and cannot silently trust a replacement.
- Local cleanup failures are visible and retryable; no false claim is made that remote revocation erases offline device secrets.
