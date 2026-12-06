# E2EE session-store implementation options

**Status: native encrypted SQLite prototype implemented; production choice not approved.** The current spike uses the sqlite3 Dart API with SQLite3MultipleCiphers directly. Drift remains a possible higher-level abstraction, but is not currently a dependency.

## Candidate stack

The sqlite3 package provides Dart bindings to SQLite on Android, iOS, Windows, macOS and Linux. It also supports WebAssembly with a separately supplied WASM module and virtual filesystem. Its documented native build hook can select SQLite3MultipleCiphers instead of ordinary SQLite:

```yaml
hooks:
  user_defines:
    sqlite3:
      source: sqlite3mc
```

SQLite3MultipleCiphers is MIT-licensed. The sqlite3 package is MIT-licensed. The resolved dependency tree and shipped notices still need to be checked at release time.

References:
- sqlite3 platform support and encrypted native/WASM options: https://pub.dev/packages/sqlite3
- Drift transactions and platform support, should a typed ORM be adopted later: https://pub.dev/packages/drift
- SQLite3MultipleCiphers license: https://github.com/utelle/SQLite3MultipleCiphers/blob/main/LICENSE
- SQLite3MultipleCiphers release notes and artifact provenance: https://github.com/utelle/SQLite3MultipleCiphers/releases

## Implemented native prototype

`apps/mobile/lib/services/sqlite_e2ee_session_store.dart` is a native-only implementation of the `E2eeSessionStore` interface.

- Requires a caller-supplied 32-byte database key.
- Checks the SQLite cipher pragma and fails closed if encrypted SQLite is unavailable.
- Applies the key before querying the schema or creating tables.
- Uses `BEGIN IMMEDIATE` for session commits and deletion.
- Stores the opaque session state/revision and processed-envelope replay marker in the same transaction.
- Uses a unique key for each session/envelope replay marker.
- Rejects stale revisions and duplicate envelopes without advancing state.
- Does not generate, persist, log, export or transmit the database key.
- Is not registered in the app and is not connected to an E2EE engine.

Tests cover persistence across reopen, a non-plaintext SQLite file header, wrong-key failure, key-length validation, stale revisions, duplicate envelopes, competing commits from independent connections and session deletion.

These are prototype tests, not a full durability/security certification. Process-kill injection, filesystem fault injection, key rotation, migration, backup/restore, actual mobile/desktop device testing and independent review remain outstanding.

## Key management is still blocking

The database key must be cryptographically random and supplied by a future platform-specific key manager. It must never be hardcoded, derived from a username/password without a reviewed KDF design, uploaded to the API, or included in logs/backups.

The current Flutter secure-storage wrapper is not yet accepted as the complete key manager. Native targets need separate validation of key generation, secure-storage behavior, backup exclusion, device migration and key deletion. A single cross-platform plugin API does not prove equivalent hardware-backed protection.

## Web remains separately gated

The native SQLite class imports the FFI-backed sqlite3 API and is not a web implementation. The sqlite3 project documents an encrypted WASM asset and browser virtual filesystems, but the app still needs a distinct web database adapter, secure key persistence, cross-tab coordination and same-origin compromise threat model. Browser-held keys are not equivalent to hardware-backed mobile keystores.

Do not enable web session persistence or claim native-equivalent protection until those items are implemented and reviewed.

## Production gates

- Validate the selected cipher and its configuration on Android, iOS, Windows, macOS and Linux CI runners and real devices.
- Verify that wrong keys fail to open existing databases and that no target silently falls back to plaintext SQLite.
- Add crash-injection and filesystem-failure tests around every transaction boundary.
- Test multiple independent processes, lock contention, transaction rollback and recovery after forced termination.
- Test schema migration, backup/restore, device migration, logout, key rotation and key deletion.
- Implement and review platform-specific key management.
- Implement the encrypted WASM adapter and test supported browsers, multi-tab access and key custody.
- Have the selected Signal-compatible library own serialization of its private ratchet state.

## Decision

Continue the native-only prototype behind an unconnected interface. Do not enable the composer or register the prototype as the production store. The web adapter, key manager, all-target device testing, crash recovery and Signal-compatible cryptography remain required before production use.
