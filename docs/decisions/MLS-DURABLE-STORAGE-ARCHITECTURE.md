# MLS durable storage architecture

**Decision status: design selected; implementation not yet approved for production.**

## Current verified constraints

- The application pins OpenMLS 0.9.2, `openmls_traits` 0.6.0 and `openmls_rust_crypto` 0.6.0.
- `OpenMlsRustCrypto` 0.6.0 fixes its `StorageProvider` associated type to `MemoryStorage`; its storage field is not replaceable through a public constructor. A durable provider therefore cannot be enabled by changing one constructor argument.
- OpenMLS exposes a SQLite storage crate, `openmls_sqlite_storage` 0.3.0, compatible with `openmls_traits` 0.6.0. It uses bundled SQLite and is MIT-licensed.
- The OpenMLS SQLite provider does not support `wasm32`. It cannot be the shared storage implementation for Web.
- The current application engine owns `OpenMlsRustCrypto` directly and has no export/restore path for the provider's complete storage records. The existing Dart encrypted SQLite snapshot store is not connected to OpenMLS storage and must not be described as durable MLS persistence.

## Required implementation shape

1. Introduce a Chat-owned provider implementing `openmls_traits::OpenMlsProvider`. Keep the exact same OpenMLS crypto and randomness implementation and ciphersuite on every target; vary only the storage backend.
2. Native targets may use the MIT OpenMLS SQLite storage provider, subject to review of its codec, transaction semantics, key handling and secure deletion behavior. The database encryption key must continue to come from the platform secure-key vault; it must never be stored beside the database.
3. Web must use a separate browser-persistent backend (IndexedDB or OPFS) implementing the same OpenMLS storage contract. Do not compile the native SQLite crate for `wasm32`, and do not fall back to volatile memory after persistence errors.
4. The storage adapter must preserve all OpenMLS records, not only a group snapshot: credentials/signers, KeyPackages, group state, epoch secrets, ratchet tree, proposal queues, own leaf nodes, resumption PSKs and other records required by the pinned OpenMLS storage version.
5. Every state-changing operation must be transactional with its application replay/idempotency marker. A crash must not leave the transport acknowledging a Commit or application message while the corresponding MLS state is missing.
6. Persisted state must be authenticated and encrypted at rest, bound to the account and device, protected against rollback, and migrated explicitly when the OpenMLS storage version changes.
7. Tests must prove create/reopen, Welcome join/reopen, Commit/reopen, KeyPackage one-time use, replay rejection, concurrent writers, interrupted writes, corrupted/tampered database rejection, account/device isolation and secure deletion.

## Why a snapshot shortcut is not accepted

Serializing an in-memory map after an operation is a possible prototype, but it is not sufficient evidence of crash-safe persistence by itself. It needs a versioned format, atomic checkpoint protocol, authenticated encryption, rollback protection, and proof that all OpenMLS writes are included before the operation is acknowledged. Do not call such a prototype production persistence without those properties.

## Release behavior

Until both native and Web backends implement the complete storage contract and the test matrix passes, keep MLS message sending and attachment upload disabled. Storage initialization, restore, migration or integrity errors must fail closed. Never fall back to plaintext or silently create an empty replacement identity when existing state cannot be restored.
