# E2EE platform architecture decision

**Status: platform-specific integration architecture selected; production provider activation is gated on license approval, implementation and security validation.**

Date: 2026-12-25

## Decision

Use one interoperable Signal Protocol implementation family, but build a platform-native adapter and key-custody layer for each target. Do not use six unrelated protocols or six incompatible crypto engines: every client must exchange messages with every other client. Platform adapters may differ; wire format, protocol version, identity semantics, prekey formats and cryptographic behavior must not.

The leading implementation candidate is Signal's Rust `libsignal` core. It provides the Double Ratchet protocol and official product-facing Java, Swift and TypeScript APIs, but Signal explicitly states that external use is unsupported and the project is AGPL-3.0. This architecture is therefore conditional on accepting and complying with AGPL-3.0 and maintaining a reproducible, pinned fork/build where required. No dependency is activated in this commit.

## Platform matrix

| Platform | Crypto integration | Private-key / database custody | Required caveats |
|---|---|---|---|
| Android | Official libsignal Android Java/JNI API behind a Flutter platform-channel adapter | Android Keystore wrapping key; encrypted SQLite session DB; hardware-backed key generation when available | Validate API level, ARMv7/ARM64/x86_64 artifacts, backup exclusion and process-death durability |
| iOS | Official libsignal Swift API behind a Flutter plugin | Keychain device-only items; encrypted SQLite session DB; Secure Enclave only for supported key operations, not assumed to hold arbitrary Signal keys | Validate iOS deployment target, app groups, keychain access groups, backup/migration behavior and simulator/device differences |
| Web | libsignal Rust/WASM build behind a dedicated web adapter; standard Flutter web (dart2js) until WASM compiler compatibility is proven | IndexedDB encrypted store; wrapping key derived/managed through WebCrypto; strict origin isolation and no localStorage for secrets | No server-side decrypt; XSS can access active plaintext; define tab locking, crash-safe commits, backup and browser support. The current Dart wrapper documents dart2wasm as unsupported |
| Windows | libsignal Rust native library through a Windows-specific FFI/plugin adapter | DPAPI-protected database key; encrypted SQLite session DB | Initial supported architecture x64; protect against roaming/backup rollback and concurrent processes |
| macOS | libsignal Rust native library through a macOS-specific FFI/plugin adapter | Keychain-protected database key; encrypted SQLite session DB | Validate Apple Silicon and Intel separately; hardened runtime, signing/notarization and keychain access policy |
| Linux | libsignal Rust native library through a Linux-specific FFI/plugin adapter | Secret Service (GNOME Keyring/KWallet where available) protects DB key; encrypted SQLite session DB | x64 and ARM64 builds must be separately produced/tested; headless environments without a secret service must fail closed or require an explicit secure setup |

The Flutter UI and transport remain shared. The platform adapters expose the same narrow `E2eeEngine` and `E2eeSessionStore` contracts. Native platform code must not invent protocol behavior or expose private keys to Dart unnecessarily.

## Cross-platform invariants

1. Pin the same reviewed libsignal protocol release/commit across all targets.
2. Publish a compatibility manifest with crypto engine version, protocol version, serialization version and supported architecture.
3. Verify public identity keys and signed-prekey signatures before session creation; key changes require explicit user verification.
4. Persist identity/prekey/session/sender-key records transactionally. Ratchet advancement and replay marker commit atomically and durably before ciphertext/plaintext is released.
5. Serialize all operations per remote device/session. No parallel ratchet operations for the same session.
6. No plaintext, private key, database key or decrypted attachment metadata reaches the API, logs, analytics, crash reports or notifications.
7. Attachments use random per-file content keys, authenticated chunked encryption, an authenticated encrypted manifest and recipient-device key wrapping.
8. Device revocation, key rotation, multi-device fan-out, backup/restore and account recovery are part of the protocol design, not optional UI additions.
9. The API stores opaque envelopes and public device bundles only. It cannot validate that arbitrary client bytes are actually ciphertext.
10. Missing native library, missing secure storage, unsupported architecture, database rollback or identity mismatch must fail closed. No plaintext fallback.

## Why not six unrelated crypto libraries?

Using different protocols or serialization per platform would make Android-to-Web, iOS-to-Windows, etc. interoperability fragile or impossible and would multiply audit scope. The selected approach uses different native bindings and OS storage because those are platform-specific requirements, while preserving one common cryptographic protocol implementation and wire format.

## Legal and release gate

The leading libsignal candidate and the Dart wrapper are AGPL-3.0; the wrapper's app-store exception does not extend to the bundled upstream libsignal binaries. Before merging the dependency or distributing binaries, the project owner must approve AGPL-3.0 obligations and the repository must include the appropriate license, complete corresponding source, notices and build scripts. No license has been added or changed by this decision.

Signal upstream also describes external use as unsupported and APIs/bridge layers as subject to change. Pin versions, maintain build provenance, review upstream changes and own the platform bridge maintenance. The official platform artifacts are not a promise of support for every target architecture; compile or package missing targets from pinned source and verify them.

## Implementation sequence

1. Obtain explicit approval to distribute this app under AGPL-3.0 and to maintain a pinned libsignal integration.
2. Create six platform adapters and platform secure-key providers; keep the shared Dart contracts.
3. Integrate Android, iOS, desktop and Web separately with the same protocol version and serialization.
4. Replace the native-only session-store prototype with per-platform durable stores. Add Web transactional IndexedDB storage and cross-tab locks.
5. Implement identity/prekey lifecycle, signed bundle verification, device verification, session establishment, encryption/decryption, multi-device fan-out and encrypted attachments.
6. Run official protocol vectors and cross-platform pairwise tests for every sender/receiver platform combination, including replay, tamper, out-of-order, concurrent sessions, crash/restart and rollback scenarios.
7. Obtain independent security review and verify reproducible release artifacts before enabling composer or attachment transmission.

## Current state

This is an architecture decision, not a completed E2EE implementation. Existing composer/API fail-closed behavior must remain until every release gate passes. The existing SQLite session store remains a native prototype only; it is not the Web store or a production session store.
