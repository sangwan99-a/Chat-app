# Device revocation and session lifecycle

**Status: installation-scoped sessions and cryptographic device-to-installation linkage implemented; client E2EE key generation and verification remain incomplete.**

## Current implementation

Authentication requires a client-generated UUID installation ID. The Flutter client creates it with a cryptographically secure random generator and persists it in platform secure storage. Registration and login submit this ID and a display label.

The API stores a separate `ClientInstallation` record, associates every refresh-session row with it, and includes the installation ID (`did`) in access JWTs. Refresh rotation preserves that association. Protected REST requests and Socket.IO handshakes require an active session family and an active installation owned by the same user. Connected sockets re-check that state every 30 seconds and disconnect after revocation.

The API exposes:
- `GET /api/v1/installations/me`
- `DELETE /api/v1/installations/:installationId`

Revoking an installation atomically marks only that installation revoked and revokes only its refresh sessions. Other installations belonging to the account remain signed in. The Flutter API client persists the installation ID and exposes list/revoke methods. The signed-in app now includes a Devices and sessions screen showing active installations and linked E2EE public-key registrations, with confirmation before either revocation action.

Each E2EE `Device` record is now linked to the authenticated `ClientInstallation` that registered it. A partial unique database index and transactional registration check permit at most one active cryptographic device record per installation. Repeated registration returns a conflict rather than creating a replacement identity. To replace a lost or compromised identity, the client must explicitly revoke the old device (or revoke the installation) before registering a new one; peers must treat the resulting key as new or changed and verify it independently. Registration derives the installation ID from the verified access token; clients cannot submit another installation ID. Public key bundles are served only for devices linked to active installations. Revoking an installation also revokes its linked E2EE device records and deletes their one-time prekeys. Revoking a single E2EE device marks only that key record revoked and deletes its one-time prekeys without signing out other installations. Legacy key records without an installation link are no longer published in key bundles. The installation ID remains an app-instance identifier, not hardware attestation or an E2EE identity key; no claim is made that this activates encryption.

Legacy refresh sessions without an installation association are rejected by protected REST/realtime authentication and cannot be refreshed. Users with such sessions must sign in again through a client version that sends an installation ID.

## Remaining production requirements

1. Ensure peer clients receive an authenticated identity-key change warning and require re-verification when a device is revoked or replaced.
2. Add durable cross-instance socket disconnect events. Current connected sockets re-check PostgreSQL state every 30 seconds.
3. Implement verified local private-key/session-store cleanup with visible, retryable failure handling. Remote revocation cannot erase secrets from an offline or compromised device.
4. Test concurrent refresh/revocation, multi-device account behavior, reconnect after revocation, offline clients, account deletion, and identity-key replacement.
5. Implement client-generated E2EE keys and audited protocol sessions before enabling message composition.

## Zero-account constraint

Use the existing PostgreSQL, Redis, NestJS and Socket.IO stack. Do not introduce a hosted identity provider, push vendor, paid revocation service, new external account, or API-key requirement.

## Acceptance criteria

- A revoked installation cannot refresh tokens, call protected APIs or join conversation rooms.
- Existing sockets for the revoked installation disconnect within the documented polling interval.
- Other installations belonging to the same account remain active.
- Revoked E2EE keys are no longer offered to peers once the cryptographic device link is implemented.
- No claim is made that remote revocation erases offline device secrets or that E2EE is active before client cryptography is verified.


## Peer-visible revocation roster

Key-bundle lookup now returns a separate, bounded list of up to 50 recently revoked device tombstones. Each tombstone includes the device ID, optional label, identity-key fingerprint and revocation time, but never returns revoked key material. The Flutter direct-conversation identity panel renders this history separately from active key bundles so a peer can see that a device was removed. This is fetched on conversation load/manual refresh, not delivered as a guaranteed push event. New devices remain first-seen/unverified and require independent fingerprint comparison.
