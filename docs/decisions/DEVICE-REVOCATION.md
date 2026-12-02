# Device revocation and session lifecycle

**Status: client-installation session binding implemented; end-to-end cryptographic device lifecycle remains incomplete.**

## Current implementation

Authentication requires a client-generated UUID installation ID. The Flutter client creates it with a cryptographically secure random generator and persists it in platform secure storage. Registration and login submit this ID and a display label.

The API stores a separate `ClientInstallation` record, associates every refresh-session row with it, and includes the installation ID (`did`) in access JWTs. Refresh rotation preserves that association. Protected REST requests and Socket.IO handshakes require an active session family and an active installation owned by the same user. Connected sockets re-check that state every 30 seconds and disconnect after revocation.

The API exposes:
- `GET /api/v1/installations/me`
- `DELETE /api/v1/installations/:installationId`

Revoking an installation atomically marks only that installation revoked and revokes only its refresh sessions. Other installations belonging to the account remain signed in. The Flutter API client now persists the installation ID and exposes list/revoke methods.

The separate `Device` record still represents published E2EE public-key material. Its older `DELETE /devices/:deviceId` operation retains the conservative account-wide session revocation behavior until cryptographic device records are explicitly linked to client installations. Do not confuse an installation ID with an E2EE identity key or claim that this work activates encryption.

Legacy refresh sessions without an installation association are rejected by protected REST/realtime authentication and cannot be refreshed. Users with such sessions must sign in again through a client version that sends an installation ID.

## Remaining production requirements

1. Link the cryptographic E2EE device record to its owning client installation without allowing clients to claim another installation's keys.
2. Revoke key bundles and prekeys belonging to the installation when it is revoked; ensure peer clients receive an identity-key change warning.
3. Add durable cross-instance socket disconnect events. Current connected sockets re-check PostgreSQL state every 30 seconds.
4. Implement verified local private-key/session-store cleanup with visible, retryable failure handling. Remote revocation cannot erase secrets from an offline or compromised device.
5. Test concurrent refresh/revocation, multi-device account behavior, reconnect after revocation, offline clients, account deletion, and identity-key replacement.
6. Add client UI for viewing and revoking installations; the API client methods exist, but the UI is not yet complete.

## Zero-account constraint

Use the existing PostgreSQL, Redis, NestJS and Socket.IO stack. Do not introduce a hosted identity provider, push vendor, paid revocation service, new external account, or API-key requirement.

## Acceptance criteria

- A revoked installation cannot refresh tokens, call protected APIs or join conversation rooms.
- Existing sockets for the revoked installation disconnect within the documented polling interval.
- Other installations belonging to the same account remain active.
- Revoked E2EE keys are no longer offered to peers once the cryptographic device link is implemented.
- No claim is made that remote revocation erases offline device secrets or that E2EE is active before client cryptography is verified.
