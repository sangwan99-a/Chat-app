# Production E2EE release gates

**Status: blocked. The application is not production E2EE-ready.**

This checklist is intentionally strict: a public KeyPackage relay and protocol-shaped interfaces do not constitute end-to-end encryption. The message composer and attachment upload paths must remain disabled until every mandatory gate below is implemented and independently verified.

## Implemented groundwork

- OpenMLS is pinned in a shared Rust workspace with one MLS profile for all six clients.
- An in-memory two-client MLS interoperability test is authored, but has not been run in this repository environment.
- The server stores and relays public KeyPackages only, with active-device checks, bounded payloads, expiry, deduplication and one-time claim semantics.
- The Flutter KeyPackage parser validates canonical Base64 and verifies the SHA-256 digest against the received bytes.
- Rust and Dart storage/engine interfaces describe the required atomic state and replay boundary.
- API message submission and attachment encryption are not connected to a production MLS engine.

## Mandatory implementation gates

1. **Native protocol engine:** compile and integrate the pinned OpenMLS engine behind one Rust FFI boundary for Android, iOS, Windows, macOS and Linux, plus a separately built WASM target for Web. Implement credential creation, KeyPackage creation, group create/join, Welcome processing, Commit processing, application protect/unprotect and state serialization.
2. **Device identity authority:** implement server-signed account/device credential attestations, public-key proof-of-possession, pinned public trust keys, rotation, expiry, revocation and identity-change UX. Never treat a BasicCredential identity string or an unverified KeyPackage as a trusted account identity.
3. **Encrypted durable storage:** implement encrypted group state, revision and replay-marker transactions with platform key custody (Android Keystore, Apple Keychain, WebCrypto, Windows DPAPI, macOS Keychain, Linux Secret Service). Add rollback detection and per-group concurrency serialization. No plaintext database or memory-only production fallback.
4. **Group lifecycle:** implement authenticated membership changes, multi-device fan-out, device removal/revocation, epoch synchronization, KeyPackage replenishment and recoverable Welcome delivery.
5. **Message relay integration:** only opaque MLS ciphertext may reach REST/Socket.IO persistence and notifications. Persist the new group state before returning a send/decrypt success. Reject plaintext, malformed envelopes, duplicate IDs, stale epochs and unknown devices.
6. **Encrypted attachments:** encrypt locally with a fresh random content key, authenticate metadata, wrap the content key inside an MLS-protected message, and upload/download ciphertext only. Verify size, digest and authenticated decryption before rendering.
7. **Cross-platform verification:** run Rust unit/integration tests, Flutter tests, API tests, database migration tests and real-device/browser interoperability for all six platforms. Include crash consistency, concurrent commits, replay, rollback, revocation, malformed input and upgrade/migration tests.
8. **Independent security review:** review protocol integration, FFI memory boundaries, key custody, identity trust, backup behavior, metadata leakage and recovery before enabling production traffic.

## Current activation policy

- The API attachment service contains an immutable source-level `E2EE_PRODUCTION_RELEASE_APPROVED = false` guard. Setting `E2EE_PRODUCTION_READY=true` and `ATTACHMENTS_ENABLED=true` is insufficient to activate transfer. The constant may only change in a reviewed release after all gates above are satisfied.

- Do not enable the message composer or attachment encryption/upload.
- Do not fall back to plaintext or the legacy Signal/Double-Ratchet interfaces.
- Do not call the in-memory test store or test credentials from production code.
- Do not mark any platform supported until its native/WASM build and interoperability tests pass.
