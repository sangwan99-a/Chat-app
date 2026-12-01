# E2EE session-store implementation options

**Status: native prototype implemented; production choice not approved.** The current spike uses the sqlite3 Dart API with SQLite3MultipleCiphers directly. Drift remains a possible higher-level abstraction, but is not currently a dependency.

## Candidate: Drift + SQLite3MultipleCiphers

Drift is a Dart/Flutter persistence layer over SQLite. Its current documentation lists Android, iOS, macOS, Linux, Windows and web support, built-in transactions and migrations. The sqlite3 package supports native builds for all five native targets and web through WebAssembly. Drift's encryption guide documents configuring native builds to use SQLite3MultipleCiphers through the sqlite3 build hook.

Candidate advantages:

- One typed Dart database layer and shared schema for all six app targets.
- SQLite transactions can place ratchet-state revision updates and replay-marker insertion in one transaction.
- Native builds can use SQLite3MultipleCiphers rather than plaintext SQLite.
- The sqlite3 package publishes an encrypted sqlite3mc.wasm asset for web use.
- Drift and sqlite3 are MIT-licensed; SQLite3MultipleCiphers is MIT-licensed. License notices still need to be retained and the complete resolved dependency tree must be checked.

Primary references:
- Drift cross-platform and transaction features: https://pub.dev/documentation/drift/latest/
- Drift web platform notes and browser storage modes: https://drift.simonbinder.eu/platforms/web/
- Drift encryption setup with SQLite3MultipleCiphers: https://drift.simonbinder.eu/platforms/encryption/
- sqlite3 native targets and encrypted WASM support: https://pub.dev/packages/sqlite3
- SQLite3MultipleCiphers license: https://github.com/utelle/SQLite3MultipleCiphers/blob/main/LICENSE

## Required implementation shape

A future prototype should use one database transaction for each session commit:

1. Begin a write transaction.
2. Check whether the envelope replay marker already exists; if so, return alreadyProcessed.
3. Read the current session revision and compare it to expectedRevision.
4. If it differs, return revisionConflict without writing.
5. Update the opaque ratchet state and increment revision.
6. Insert the processed-envelope marker.
7. Commit both writes together.

Session deletion must delete the session row and all replay markers in one transaction. Unique constraints should protect the session/envelope marker pair. The database implementation must not expose a committed result until the transaction has completed successfully.

This is only a proposed SQL transaction plan. It still needs tests against the actual database engine, including simultaneous independent connections, process termination and crash recovery.

## Key management is the blocking issue

Database-file encryption does not solve key custody. The database key must be a cryptographically random secret generated locally and protected by platform-appropriate secure storage. It must never be hardcoded, derived from a username/password without a reviewed KDF design, uploaded to the API, or included in logs/backups.

Native targets need separate validation of key generation, secure-storage behavior, backup exclusion, device migration and key deletion. A single cross-platform plugin API does not prove that all platforms provide equivalent hardware-backed protection.

Web needs a distinct security model. Drift may use OPFS or IndexedDB-backed storage, depending on browser capabilities. Its documentation notes that Chrome on Android without the required cross-origin isolation headers cannot provide shared-worker multi-tab coordination, so concurrent tabs may race. Web Crypto key persistence and same-origin script compromise also require explicit threat-model review. A browser-held key is not equivalent to a hardware-backed mobile keystore. Until this is resolved, web session persistence must not be represented as having native-equivalent protection.

## Prototype gates before adding dependencies

- Verify current package versions, Dart/Flutter SDK requirements, transitive licenses and native build hooks.
- Build and run encrypted-database tests on Android, iOS, Windows, macOS and Linux CI runners.
- Build and test the encrypted WASM database in supported browsers, including Safari and mobile Chrome.
- At startup, fail closed if the selected cipher is unavailable; never silently fall back to plaintext SQLite.
- Verify that a wrong key fails to open the database and that the cipher is actually enabled.
- Test transaction rollback, competing writers, replay uniqueness, process-kill recovery, schema migration, backup/restore and key rotation.
- Keep the web implementation separately gated until its multi-tab and key-custody model is accepted.

## Decision

Drift + SQLite3MultipleCiphers is the strongest currently identified open-source candidate for a prototype because it offers a common SQL transaction model and encrypted native builds, with an encrypted WASM route documented for web. It is **not yet approved for production**. No database dependency is added by this evaluation, no encryption key is generated, and no production session store is registered.

The composer remains disabled until the storage prototype, key management, Signal-compatible cryptography, identity verification and security review all pass.
