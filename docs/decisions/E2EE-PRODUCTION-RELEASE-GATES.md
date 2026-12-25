# Production E2EE release gates

**Status: deferred future capability. The current MVP deliberately uses authenticated server-readable messaging and file transfer; it is not E2EE.**

This checklist applies only to a future E2EE release. A public KeyPackage relay and protocol-shaped interfaces do not constitute end-to-end encryption. The MVP composer and attachment upload paths are intentionally enabled for ordinary server-readable content; they must not be described as encrypted. If E2EE is later reintroduced, an explicitly separate E2EE mode must remain disabled until every mandatory gate below is implemented and independently verified.

## Implemented groundwork

- OpenMLS is pinned in a shared Rust workspace with one MLS profile for all six clients.
- An in-memory two-client MLS interoperability test is authored, but has not been run in this repository environment.
- The server stores and relays public KeyPackages only, with active-device checks, bounded payloads, expiry, deduplication and one-time claim semantics.
- KeyPackage claims now require an authenticated requester and a stable client claim ID. Device and installation rows are held with shared locks during claim consumption and every retry/concurrent-recovery return path, preventing a concurrent revocation from racing the authorization check. Claim IDs are also validated at the service boundary before recipient lookup, in addition to DTO validation. The same requester/ID/recipient recovers the original package after a lost response or concurrent identical request; claim IDs cannot be reused for another recipient. Consumed claim records are retained for seven days for recovery. Recovery is denied after the package device or installation is revoked, and an already-expired KeyPackage is never returned on a retry (the API responds with HTTP 410 so the client can create a fresh claim).
- The Flutter KeyPackage parser validates canonical Base64 and verifies the SHA-256 digest against the received bytes.
- Rust and Dart storage/engine interfaces describe the required atomic state and replay boundary.
- The OpenMLS operation core now has native C ABI and WebAssembly adapter source, with conditional Dart FFI/JS-interop facades and source-level ABI integration tests. Native/WASM binaries, Flutter runner packaging and target compilation are still unverified.
- Historical note: message submission previously returned HTTP 503 while E2EE was a release blocker. This behavior was superseded by the later MVP decision to ship server-readable messages; the active controller now calls the authenticated message service.
- The dormant message persistence service independently rejects non-canonical Base64, envelopes above 256 KiB and protocol versions other than 1 before database access. These checks are defense-in-depth, not evidence that a payload is valid MLS ciphertext.
- Historical note: attachment transfer was previously guarded by an immutable E2EE release constant. That gate was removed for the server-readable MVP; attachment transfer now uses ATTACHMENTS_ENABLED plus authenticated membership and private-storage checks.

## Mandatory implementation gates

1. **Native protocol engine:** source-level OpenMLS operations, native C ABI and WebAssembly API are implemented. Still required: compile and bundle the native library for Android, iOS, Windows, macOS and Linux; build and bundle the WASM package for Web; implement durable OpenMLS provider/group-state serialization and restoration; then verify Welcome, Commit and application-message interoperability on every target.
2. **Device identity authority:** implement server-signed account/device credential attestations, public-key proof-of-possession, pinned public trust keys, rotation, expiry, revocation and identity-change UX. Never treat a BasicCredential identity string or an unverified KeyPackage as a trusted account identity.
3. **Encrypted durable storage:** implement encrypted group state, revision and replay-marker transactions with platform key custody (Android Keystore, Apple Keychain, WebCrypto, Windows DPAPI, macOS Keychain, Linux Secret Service). Add rollback detection and per-group concurrency serialization. No plaintext database or memory-only production fallback.
4. **Group lifecycle:** implement authenticated membership changes, multi-device fan-out, device removal/revocation, epoch synchronization, KeyPackage replenishment and recoverable Welcome delivery.
5. **Message relay integration:** only opaque MLS ciphertext may reach REST/Socket.IO persistence and notifications. Persist the new group state before returning a send/decrypt success. Reject plaintext, malformed envelopes, duplicate IDs, stale epochs and unknown devices.
6. **Encrypted attachments:** encrypt locally with a fresh random content key, authenticate metadata, wrap the content key inside an MLS-protected message, and upload/download ciphertext only. Verify size, digest and authenticated decryption before rendering.
7. **Cross-platform verification:** run Rust unit/integration tests, Flutter tests, API tests, database migration tests and real-device/browser interoperability for all six platforms. Include crash consistency, concurrent commits, replay, rollback, revocation, malformed input and upgrade/migration tests.
8. **Independent security review:** review protocol integration, FFI memory boundaries, key custody, identity trust, backup behavior, metadata leakage and recovery before enabling production traffic.

## Future E2EE activation policy

- The current MVP message and attachment paths are server-readable and are not E2EE.
- `ATTACHMENTS_ENABLED=true` enables ordinary private-storage file transfer; it does not enable encryption.
- The MVP message controller accepts authenticated TEXT and FILE messages through the normal service path; it does not claim Base64 payloads are ciphertext.
- The OpenMLS engine, device-key roster, and KeyPackage/control-event relays remain experimental/deferred and are not used to encrypt active MVP messages.
- If a future release adds E2EE, it must use a separate explicit activation decision after every mandatory gate above is completed, tested on all supported platforms, and independently reviewed.
- Never silently switch between encrypted and plaintext modes. Any future E2EE mode must fail closed and clearly identify its encryption state to users.

## Client protocol boundary consistency

The Flutter MLS application envelope is capped at 256 KiB, matching the Rust envelope and API transport limit. MLS group snapshots remain a separate 16 MiB local-state limit. Relay control events are capped at 256 KiB after Base64 decoding. The Flutter private-material vault rejects empty or greater-than-1-MiB records and validates canonical Base64 on read. These limits do not change the blocked release decision or activate messaging/attachments.
