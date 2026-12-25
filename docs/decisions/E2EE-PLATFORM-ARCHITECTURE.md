# E2EE platform architecture decision

**Status: OpenMLS is the selected permissive-license candidate; integration and production activation remain gated on compatibility, platform testing and security review.**

Date: 2026-12-25

## License decision

The project will not adopt AGPL-3.0 dependencies for its E2EE engine. The owner wants a free/open-source implementation with a permissive license and no paid service or required external account.

The selected candidate is **OpenMLS**, an MIT-licensed Rust implementation of the IETF Messaging Layer Security standard (RFC 9420). Do not add Signal's AGPL-3.0 libsignal or AGPL-licensed Dart Vodozemac bindings. This is a candidate selection, not a claim that E2EE is already implemented.

OpenMLS is a protocol engine, not a complete messaging product. We must implement the application-specific credential and identity model, key-package publication and validation, group lifecycle, storage provider, delivery/synchronization, device management, attachment encryption and recovery policy around it.

## Why OpenMLS

- MIT license, suitable for this project's permissive open-source licensing preference.
- Rust core with a WebAssembly build feature and Rust targets for Android, iOS, Windows, macOS and Linux.
- Implements MLS as specified by IETF RFC 9420, giving all six clients one common protocol and interoperable wire format.
- An independent SRLabs security assessment was published in 2026. The project maintainers report eight findings, including one High-severity issue; fixes for seven were merged into OpenMLS 8.1/7.3, while one Low-severity issue was still being addressed in the audit summary. The exact version selected for this app must be checked against the report and subsequent advisories. An audit is not a guarantee of security.

References:
- https://github.com/openmls/openmls
- https://openmls.tech/
- https://blog.phoenixrd.com/openmls-independent-security-audit/

## Protocol decision

Use one OpenMLS-based MLS protocol implementation for every platform. Do not use unrelated encryption protocols or platform-specific wire formats.

MLS supports groups of two or more members, so direct conversations can be represented as two-member groups. The app must define and test its own policy for group creation, invitations, membership changes, device leaves, key-package replenishment, message ordering, delivery retries, history sharing, and multi-device membership. These policies are not supplied automatically by the cryptographic library.

All six clients must agree on:
- RFC 9420 version and selected ciphersuite;
- credential format and account/device identity binding;
- key-package format, lifetime, replenishment and one-time use;
- group identifier and conversation-to-group mapping;
- authenticated application message framing and serialization version;
- attachment key wrapping and encrypted manifest format.

Never invent a custom cryptographic primitive. Use OpenMLS and reviewed RustCrypto/provider implementations; pin all dependency versions and audit transitive dependencies.

## Platform integration matrix

The common Rust crypto core and protocol behavior remain identical. Only FFI/build integration and secure key custody differ.

| Platform | Integration | Local secret/state custody | Required validation |
|---|---|---|---|
| Android | Compile the shared Rust core for Android ABIs and expose a narrow Flutter FFI/plugin adapter | Android Keystore protects the database wrapping key; encrypted transactional local store holds MLS state | ARM64 first; test minimum Android API, process death, backup exclusion, restore and device migration |
| iOS | Compile the same Rust core for iOS and expose it through a Flutter FFI/plugin adapter | Keychain device-only item protects the database wrapping key; encrypted transactional local store holds MLS state | Physical devices and simulator, supported deployment target, backup/migration and app reinstall behavior |
| Web | Compile OpenMLS with its WASM feature and expose a web-specific adapter | IndexedDB for durable encrypted state; WebCrypto-managed wrapping key; no secrets in localStorage | Browser matrix, origin isolation, tab locking, worker lifecycle, transaction/crash recovery and XSS threat model |
| Windows | Compile the same Rust core for Windows and expose a native FFI adapter | DPAPI protects the database wrapping key; encrypted transactional local store | x64 first; test concurrent processes, profile changes, backup rollback and installer upgrades |
| macOS | Compile the same Rust core for Apple targets and expose a native FFI adapter | Keychain protects the database wrapping key; encrypted transactional local store | Apple Silicon and Intel separately; hardened runtime, signing/notarization and keychain access |
| Linux | Compile the same Rust core for Linux architectures and expose a native FFI adapter | Secret Service/KWallet protects the database wrapping key; encrypted transactional local store | x64 first, ARM64 separately; headless/no-keyring behavior must fail closed or require explicit secure setup |

OpenMLS upstream currently lists these CI targets as built and tested: x86_64 Linux, x86_64 Windows, aarch64 macOS and aarch64 Linux. Android, iOS, x86_64 macOS and wasm32 are listed as built on CI but not tested by that project CI. Therefore this repository must establish and maintain its own six-platform build and runtime test matrix. Do not advertise all-platform support until that matrix passes.

Flutter Rust Bridge or another MIT/BSD/Apache-compatible FFI layer may be evaluated, but its exact version, generated code and transitive licenses must be checked before adoption. Keep the Dart-facing API narrow; do not expose raw key material to widgets or logging.

## Cross-platform security invariants

1. Pin one reviewed OpenMLS release, Rust toolchain, crypto provider, ciphersuite and serialization format across all platforms.
2. Bind every MLS credential to the authenticated account and device identity. Validate credential signatures and authorization before accepting commits or application messages.
3. Define a user-verifiable identity/fingerprint process and explicit behavior when a device identity changes.
4. Persist MLS group state and processed-message/replay markers atomically. A crash must not permit state rollback or duplicate application delivery.
5. Serialize state-changing operations per MLS group and handle out-of-order delivery, duplicate commits, fork resolution and concurrent devices according to a documented policy.
6. Keep private keys, plaintext, database wrapping keys and decrypted attachment metadata out of API payloads, logs, analytics, crash reports and push notifications.
7. Encrypt attachments on the sender device with random per-file keys; authenticate chunks and an encrypted manifest; distribute file keys only inside authenticated MLS-protected application messages.
8. Design device addition/removal, key rotation, multi-device fan-out, backup/restore and account recovery explicitly.
9. The server stores opaque encrypted application envelopes and only the public metadata required for routing. It must not have group secrets or attachment keys.
10. Missing native/WASM library, unavailable secure storage, unsupported architecture, invalid credentials, state rollback or identity mismatch must fail closed. No plaintext fallback.

## Migration from the previous Signal-oriented design

The earlier architecture document proposed Signal/libsignal and AGPL-3.0. That proposal is superseded by this decision. Existing generic E2EE interfaces and encrypted session-store prototype may be adapted, but Signal-specific concepts such as X3DH, Double Ratchet, Signal prekeys, sender keys and Signal wire envelopes must not be represented as MLS functionality. Review every existing contract before wiring it to OpenMLS.

No AGPL-3.0 dependency is approved by this decision. No E2EE dependency is activated in this commit.

## Implementation sequence and release gates

1. Inventory current E2EE interfaces and separate protocol-neutral storage/transport from Signal-specific assumptions.
2. Add a Rust workspace containing a minimal OpenMLS wrapper with pinned versions and a documented MIT-compatible dependency/license inventory.
3. Prove the same RFC 9420 test vectors and two-client interoperability on Android, iOS, Web, Windows, macOS and Linux. Include architecture-specific build jobs; compile-only is not runtime support.
4. Implement authenticated account/device credentials, key-package lifecycle, two-member direct conversations, group membership changes, encrypted application messages and persistent group state.
5. Implement secure storage adapters and atomic state/replay commits on every platform, including IndexedDB transactions and cross-tab coordination on Web.
6. Implement multi-device behavior, encrypted attachments, recovery and identity verification.
7. Test tampering, replay, duplicate/out-of-order messages, concurrent commits, restart, rollback, device revocation, malicious membership changes and cross-platform pairwise interoperability.
8. Obtain an independent review of this app's integration, threat model and protocol policy. Reconcile OpenMLS audit findings and current dependency advisories before release.
9. Only after all gates pass may the composer and encrypted attachment transmission be enabled.

## Current application state

This is a license and architecture decision only. Production E2EE is not complete or active. Keep the composer and API fail-closed behavior. The existing native encrypted SQLite session-store prototype is not yet an MLS storage provider and is not a production session store. Local attachment selection remains local-only; attachment upload must stay disabled until ciphertext is produced and verified by the integrated MLS-based client.
