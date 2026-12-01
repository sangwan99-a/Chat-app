# E2EE session-store contract

**Status: interface plus native encrypted SQLite prototype. No production transactional store is approved.**

The client now defines `E2eeSessionStore` in `apps/mobile/lib/services/e2ee_protocol.dart`. It is deliberately separate from `E2eePrivateMaterialVault`, which only provides scoped opaque key-value records.

## Required semantics

A Signal Double Ratchet operation advances mutable state. Concurrent sends/receives, duplicate delivery and process termination must not leave state partially committed.

The store contract therefore requires:

- A monotonically increasing revision per session.
- Compare-and-swap commits against the revision read by the crypto engine.
- Atomic persistence of the next opaque ratchet state and the processed-envelope replay marker.
- A duplicate envelope marker must never advance the ratchet a second time.
- A revision conflict must cause the engine to reload state and follow the selected protocol library's safe retry behavior; it must not reuse stale state.
- Deleting a session must remove its state and replay markers together.
- Session IDs are opaque identifiers, not usernames or conversation titles.
- Store implementations must serialize concurrent operations per session and survive process crashes without exposing partially committed state.

## Why the existing secure-storage vault is not enough

The current Flutter secure-storage adapter exposes individual read/write/delete calls. It does not promise atomic multi-record transactions, compare-and-swap, rollback resistance or cross-process locking. Wrapping multiple writes in a Dart mutex would only serialize one process and would not make a crash-safe durable transaction.

It must not be adapted to this interface by pretending sequential writes are atomic.

## Production implementation gates

Before a production implementation is accepted:

1. Choose a reviewed storage primitive with documented atomic transactions on each supported platform, or use a reviewed encrypted database with transactions and a defensible key-protection design.
2. Review web storage separately. Browser storage is exposed to same-origin script compromise and cannot be represented as equivalent to a hardware-backed mobile keystore.
3. Ensure key-encryption keys are generated and managed by platform secure storage; never hardcode or sync them to the API.
4. Add crash-injection tests at every write boundary, concurrent send/receive tests, duplicate/replay tests and rollback/revision-conflict tests.
5. Test app upgrades, device migration, backup/restore, logout and device revocation semantics.
6. Have the chosen crypto library own serialization of its private ratchet state. The app must not parse or mutate protocol internals.

## Security behavior

The crypto engine must commit the advanced ratchet state before releasing plaintext to the UI or ciphertext to the network. If a commit fails, the operation fails closed and the message must not be sent or displayed as successfully decrypted.

No production `E2eeEngine` or `E2eeSessionStore` implementation is currently registered. The message composer remains disabled.

## Current implementation evaluation

A native-only encrypted SQLite prototype is implemented in `apps/mobile/lib/services/sqlite_e2ee_session_store.dart`, using the sqlite3 package with SQLite3MultipleCiphers. It is deliberately not registered in the app or crypto engine. Its caller-supplied key manager, real-device validation, crash-recovery testing and web adapter are still missing. See [E2EE-SESSION-STORE-OPTIONS.md](E2EE-SESSION-STORE-OPTIONS.md).


The separate `E2eePrivateMaterialVault` supports scoped deletion of all stored private-material records for a device or account. This cleanup is sequential and is not atomic; a platform storage failure may leave partial records. Callers must surface failure and retry. It must not be treated as a substitute for secure key lifecycle, key rotation or recovery.
