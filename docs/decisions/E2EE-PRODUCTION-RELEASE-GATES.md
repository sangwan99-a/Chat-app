# Production E2EE release gates

**Status: blocked. The application is not production E2EE-ready.**

This checklist is intentionally strict: a public KeyPackage relay and protocol-shaped interfaces do not constitute end-to-end encryption. The message composer and attachment upload paths must remain disabled until every mandatory gate below is implemented and independently verified.

## Implemented groundwork

- OpenMLS is pinned in a shared Rust workspace with one MLS profile for all six clients.
- An in-memory two-client MLS interoperability test is authored, but has not been run in this repository environment.
- The server stores and relays public KeyPackages only, with active-device checks, bounded payloads, expiry, deduplication and one-time claim semantics.
- KeyPackage claims now require an authenticated requester and a stable client claim ID. Device and installation rows are held with shared locks during claim consumption and every retry/concurrent-recovery return path, preventing a concurrent revocation from racing the authorization check. Claim IDs are also validated at the service boundary before recipient lookup, in addition to DTO validation. The same requester/ID/recipient recovers the original package after a lost response or concurrent identical request; claim IDs cannot be reused for another recipient. Consumed claim records are retained for seven days for recovery. Recovery is denied after the package device or installation is revoked, and an already-expired KeyPackage is never returned on a retry (the API responds with HTTP 410 so the client can create a fresh claim).
- The Flutter KeyPackage parser validates canonical Base64 and verifies the SHA-256 digest against the received bytes.
- Rust and Dart storage/engine interfaces describe the required atomic state and replay boundary.
- The OpenMLS operation core now has native C ABI and WebAssembly adapter source, with conditional Dart FFI/JS-interop facades and source-level ABI integration tests. Native/WASM binaries, Flutter runner packaging and target compilation are still unverified.
- API message submission remains HTTP 503 and never calls the persistence service; the controller regression test explicitly submits Base64-encoded plaintext and confirms rejection.
- The dormant message persistence service independently rejects non-canonical Base64, envelopes above 256 KiB and protocol versions other than 1 before database access. These checks are defense-in-depth, not evidence that a payload is valid MLS ciphertext.
- Attachment create, complete, download and remove operations are all guarded by the immutable source-level release approval constant; environment variables cannot enable them.

## Mandatory implementation gates

1. **Native protocol engine:** source-level OpenMLS operations, native C ABI and WebAssembly API are implemented. Still required: compile and bundle the native library for Android, iOS, Windows, macOS and Linux; build and bundle the WASM package for Web; implement durable OpenMLS provider/group-state serialization and restoration; then verify Welcome, Commit and application-message interoperability on every target.
2. **Device identity authority:** implement server-signed account/device credential attestations, public-key proof-of-possession, pinned public trust keys, rotation, expiry, revocation and identity-change UX. Never treat a BasicCredential identity string or an unverified KeyPackage as a trusted account identity.
3. **Encrypted durable storage:** implement encrypted group state, revision and replay-marker transactions with platform key custody (Android Keystore, Apple Keychain, WebCrypto, Windows DPAPI, macOS Keychain, Linux Secret Service). Add rollback detection and per-group concurrency serialization. No plaintext database or memory-only production fallback.
4. **Group lifecycle:** implement authenticated membership changes, multi-device fan-out, device removal/revocation, epoch synchronization, KeyPackage replenishment and recoverable Welcome delivery.
5. **Message relay integration:** only opaque MLS ciphertext may reach REST/Socket.IO persistence and notifications. Persist the new group state before returning a send/decrypt success. Reject plaintext, malformed envelopes, duplicate IDs, stale epochs and unknown devices.
6. **Encrypted attachments:** encrypt locally with a fresh random content key, authenticate metadata, wrap the content key inside an MLS-protected message, and upload/download ciphertext only. Verify size, digest and authenticated decryption before rendering.
7. **Cross-platform verification:** run Rust unit/integration tests, Flutter tests, API tests, database migration tests and real-device/browser interoperability for all six platforms. Include crash consistency, concurrent commits, replay, rollback, revocation, malformed input and upgrade/migration tests.
8. **Independent security review:** review protocol integration, FFI memory boundaries, key custody, identity trust, backup behavior, metadata leakage and recovery before enabling production traffic.

## Current activation policy

- The API attachment service contains an immutable source-level `E2EE_PRODUCTION_RELEASE_APPROVED = false` guard. Setting `E2EE_PRODUCTION_READY=true` and `ATTACHMENTS_ENABLED=true` is insufficient to activate transfer. The constant may only change in a reviewed release after all gates above are satisfied.
- The REST message-send controller always returns HTTP 503 until the reviewed client MLS provider is integrated. Base64 is an encoding, not proof of encryption.
- The dormant persistence service accepts only canonical Base64 envelopes up to 256 KiB and protocol version 1. Its idempotency key is bound to the conversation, device, kind, protocol version and exact ciphertext bytes; reuse with different content returns conflict, including the concurrent-insert recovery path.
- Idempotent message retries still require the sender device to be active and linked to the authenticated installation; a revoked device cannot retrieve a prior ciphertext response by replaying its client message ID. Message deletion re-locks active membership and the message row in its transaction before clearing ciphertext and publishing the tombstone.
- If a concurrent insert wins the unique client-message ID race, retry recovery now re-locks active membership, installation and device, and rechecks direct-chat block state before returning the winner's ciphertext. A revocation or block that wins the race prevents recovery.
- The MLS KeyPackage and control-event relays are transport primitives only. They do not attest credentials, validate OpenMLS state, or make the client production-ready.
- MLS control-event pagination holds an active-membership row lock for the complete bounded page read. The unique-key retry-recovery path rechecks membership, installation and device revocation under locks before returning stored event bytes.

- Do not enable the message composer or attachment encryption/upload.
- Do not fall back to plaintext or the legacy Signal/Double-Ratchet interfaces.
- Do not call the in-memory test store or test credentials from production code.
- Do not mark any platform supported until its native/WASM build and interoperability tests pass.


## Client protocol boundary consistency

The Flutter MLS application envelope is capped at 256 KiB, matching the Rust envelope and API transport limit. MLS group snapshots remain a separate 16 MiB local-state limit. Relay control events are capped at 256 KiB after Base64 decoding. The Flutter private-material vault rejects empty or greater-than-1-MiB records and validates canonical Base64 on read. These limits do not change the blocked release decision or activate messaging/attachments.
