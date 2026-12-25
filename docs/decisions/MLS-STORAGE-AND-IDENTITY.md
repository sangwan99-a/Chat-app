# MLS identity and durable state contracts

**Status: Contract design only. No production credential authority or durable platform store is connected.**

## Account/device credential binding

An MLS BasicCredential identity string alone is not sufficient proof that a device belongs to an authenticated Chat account. The production design must bind an account ID, device ID, MLS signature public key, credential version, issuance time and expiry to an authenticated enrollment event.

Required flow:
1. The user authenticates to the Chat account service over TLS.
2. A new device generates its MLS signature key pair locally using the selected OpenMLS crypto provider. The private key never leaves that device.
3. The device submits only its public signature key and proof of possession over the authenticated channel.
4. The account service authorizes enrollment and issues a short-lived, versioned device-binding attestation. It must be cryptographically signed by a pinned server trust key and include exact account/device IDs and public-key fingerprint.
5. Credential validation verifies the attestation signature, expiry, account/device status and key fingerprint before accepting the credential or key package.
6. Revoking a device prevents new key packages and new group membership. Existing groups receive an authenticated MLS Remove/Commit and remaining members process it.
7. Key changes require explicit identity-change UX and a new verification fingerprint; never silently overwrite a previously verified identity.

The server signing key is a trust anchor and must be rotated with a documented overlap period. It must not be embedded as a private key in clients. Server public trust keys may be pinned in clients with a safe rotation mechanism. The server must not receive MLS private signing keys.

**Important:** The in-memory two-client test uses BasicCredential identities for protocol mechanics only. It does not establish account binding or authentication policy. Credential authority, attestation format and verification code are not implemented in this milestone.

## Durable MLS state

The Rust module crypto/crates/chat-mls/src/storage.rs defines the required MlsStateStore boundary.

A conforming store persists atomically:
- opaque serialized OpenMLS group state;
- a monotonically increasing revision;
- processed-envelope/replay markers.

The new state and replay marker must commit in one transaction. A crash between them must not cause a valid message to be replayed or a group epoch to roll back. Concurrent updates for one group must use compare-and-swap semantics.

### Platform adapters

| Platform | Encrypted state database | Wrapping-key custody | Transaction/coordination requirement |
|---|---|---|---|
| Android | Encrypted SQLite | Android Keystore | SQLite transaction; exclude key/state from insecure backups |
| iOS | Encrypted SQLite | Keychain device-only item | SQLite transaction; document reinstall and migration behavior |
| Web | IndexedDB | WebCrypto-managed non-exportable wrapping key where supported | One read-write transaction; cross-tab coordination and origin isolation |
| Windows | Encrypted SQLite | DPAPI | Atomic transaction; protect against profile/backup rollback |
| macOS | Encrypted SQLite | Keychain | Atomic transaction; test Apple Silicon and Intel |
| Linux | Encrypted SQLite | Secret Service/KWallet | Atomic transaction; fail closed if secure keyring is unavailable |

These are target designs, not implemented adapters. The Rust contract intentionally has no insecure in-memory or plaintext fallback implementation. A backend that cannot provide encryption, atomic commits, replay protection and rollback detection must return an error and keep messaging disabled.

## MLS state migration

The previous Flutter contracts are Signal-oriented: signed prekeys, one-time prekeys, Double Ratchet snapshots and Signal session IDs. They are not MLS primitives and must not be wired to OpenMLS.

Before replacing them, add an MLS-specific Dart boundary for:
- credential enrollment and verification;
- key-package creation, publication and consumption;
- MLS group creation/join/commit processing;
- authenticated application message protect/unprotect;
- persistent group-state operations;
- device add/remove and epoch synchronization;
- encrypted attachment key envelopes.

Keep old interfaces unused and clearly deprecated until all call sites have migrated. Do not translate a Signal session snapshot into an MLS group snapshot.

## Release gates

Production activation requires real encrypted platform stores, account/device attestation verification, group lifecycle integration, cross-platform interoperability tests, replay/rollback/concurrency tests, and independent review. Composer and attachment uploads remain fail-closed until all gates pass.
