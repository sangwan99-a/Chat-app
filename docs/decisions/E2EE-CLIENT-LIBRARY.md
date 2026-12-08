# E2EE client cryptography decision

**Status: no production cryptography dependency selected; integration remains blocked by licensing, platform and storage requirements.**

## Requirements

- Signal Protocol session establishment and Double Ratchet message encryption.
- Durable per-device identity, signed prekey, one-time prekey, and session stores.
- Peer identity / safety-number verification and changed-key warnings.
- All product platforms: Android, iOS, Web, Windows, macOS and Linux.
- No private keys, session secrets or plaintext on the API.
- Reproducible builds, security review, protocol interoperability tests and documented third-party notices.

## Candidate assessment (reviewed 2026-12-05)

### `libsignal` Dart wrapper

The pub.dev `libsignal` wrapper is now at version 9.0.1 and advertises Android, iOS, macOS, Linux, Windows and Web/WASM support, with Dart SDK 3.10+. Its published platform matrix is not uniform: Windows is x64-only and Linux lists arm64/x64. The package documents automatic build-hook downloads of native libraries or WASM, so release provenance, offline/reproducible builds and every platform artifact require review. The wrapper is AGPL-3.0 with an app-store exception, but its own license notes that the exception does not extend to the bundled upstream Signal library, which remains AGPL-3.0. This creates a material distribution/licensing question that cannot be solved by treating the package as merely a permissive Flutter dependency. The wrapper and its native/WASM packaging also require independent code, release and security review; platform badges are not evidence of an audit.

Sources:
- https://pub.dev/packages/libsignal
- https://pub.dev/packages/libsignal/versions
- https://github.com/signalapp/libsignal

### `libsignal_protocol_dart`

A pure-Dart Signal Protocol implementation is available and advertises broad Flutter platform support, but it is GPL-3.0 licensed. It is not the official Signal implementation and would need substantial independent cryptographic review, interoperability testing and platform-specific validation.

Sources:
- https://pub.dev/packages/libsignal_protocol_dart
- https://pub.dev/packages/libsignal_protocol_dart/license

### Official Signal `libsignal`

Signal's upstream repository exposes Java, Swift and TypeScript APIs over Rust. Its maintainers explicitly state that use outside Signal is unsupported and that APIs and implementations may change without notice. It is not a drop-in Dart/Flutter dependency; using it directly would require native bindings and a Web/WASM strategy.

Source:
- https://github.com/signalapp/libsignal



### Updated upstream constraints

The current upstream Signal README describes Java, Swift and TypeScript as its product-facing APIs and explicitly says use outside Signal is unsupported; APIs and implementations may change without notice. Direct upstream integration would therefore require us to own native bindings and a Web/WASM path, while accepting an unsupported integration surface. The Dart wrapper improves platform reach but does not remove the license, provenance, maintenance, interoperability or security-review gates above.

This review does **not** authorize adding `libsignal` 9.0.1 or any other candidate to `pubspec.yaml`. The zero-cost rule is not a license-compatibility waiver, and a dependency being gratis does not make its use legally or cryptographically acceptable. The composer remains disabled.

## Additional review — 2026-12-08

A fresh review of the current package and upstream documentation found additional blockers that reinforce the existing no-selection decision:

- The current pub.dev wrapper is `libsignal 9.0.1`. Its package page marks the publisher as unverified and documents a platform matrix with Android SDK 24+, iOS 13+, macOS 10.15+, Linux arm64/x64, Windows x64 and Web/WASM. That is not equivalent to validating every device architecture in our six-platform target. The page also states that message types are parsed, not authenticated: deserialization checks structure only, so callers must still use the protocol's authenticated decrypt/verification path and must not treat parsing as authenticity.
- The wrapper downloads precompiled native libraries from GitHub Releases during build hooks and downloads WASM files for web builds. Although the page says downloads are SHA-256 checked, this introduces a release-provenance and build-network dependency that conflicts with fully offline/reproducible builds unless we pin, mirror and verify artifacts ourselves.
- The wrapper's own code and bundled upstream Signal library are AGPL-3.0. Its app-store exception applies to the wrapper code only; the page explicitly says it does not extend to the bundled upstream binaries. This remains incompatible with assuming the dependency is a simple drop-in free library.
- The official `signalapp/libsignal` repository confirms its supported product-facing APIs are Java, Swift and TypeScript and explicitly says use outside Signal is unsupported; APIs and bridge layers may change without notice. A Flutter integration would require us to own and maintain native bindings plus a distinct Web/WASM path.
- The newer pure-Dart `dart_signal_protocol` candidate advertises an AGPL-3.0 license, states that the directly consumed package has no verified production deployment and no external third-party audit, uses a SnowChat-specific wire format that is not compatible with libsignal, and documents caller-responsibility risks such as ratchet rollback on failed decrypt and an in-memory-only sealed-sender replay cache. It is therefore not an acceptable substitute merely because it has no native dependencies.

Sources reviewed:
- https://pub.dev/packages/libsignal
- https://pub.dev/packages/libsignal/versions/9.0.1
- https://github.com/signalapp/libsignal
- https://github.com/kennss/dart-signal-protocol

This review does not create a new selection or waive the acceptance gates. The package's advertised platform support and internal maintainer testing are not a substitute for independent review, licensing approval, protocol interoperability and our own persistent-store/replay/crash tests. Keep the API send endpoint fail-closed and the composer disabled.
 
## Decision

Do not add a cryptography package to the production Flutter dependency graph yet. In particular, do not silently accept AGPL/GPL obligations or claim that a package's platform badges constitute a security audit.

Keep the API ciphertext-only boundary and the Flutter cryptography adapter boundary. Before enabling message composition, complete:
1. Legal review of the chosen implementation and transitive native dependencies.
2. Platform/architecture matrix testing on actual CI runners and devices.
3. Review of the wrapper, build hooks, native binaries and update provenance.
4. Protocol interoperability tests against official Signal test vectors / compatible clients.
5. Durable encrypted session-store implementation with crash-safe transactions.
6. Peer identity verification and key-change UX.
7. Independent security review and a documented vulnerability response process.

Until those gates pass, the chat thread is read-only and intentionally does not render message payloads or offer a plaintext composer.


## Current repository compatibility findings

- The Flutter app currently declares Dart SDK `>=3.10.0 <4.0.0`, matching the assessed `libsignal` Dart wrapper's minimum Dart SDK. The E2EE adapter also now rejects signed-prekey and one-time-prekey IDs outside the API's positive 32-bit integer range, preventing locally constructed bundles that the backend cannot represent. This SDK compatibility alone does not resolve the wrapper's AGPL-3.0 licensing, publisher-verification, platform-validation or security-review blockers.
- That wrapper is AGPL-3.0 licensed, as is its bundled upstream Signal library. The project has no legal approval to accept those obligations; it is therefore not an acceptable default for this repository.
- The existing `E2eePrivateMaterialVault` is only a scoped secure-storage adapter for opaque byte records. It has no atomic multi-record transaction, crash-safe ratchet commit, rollback protection, protocol-specific serialization or concurrency control. It must not be treated as a Signal session store.
- CI now attempts compile builds for Android, iOS, Web, Windows, macOS and Linux on their corresponding hosted runner operating systems. A successful compile is not evidence of cryptographic correctness or platform secure-storage guarantees.

The client-side provider boundary is now defined in [`e2ee_protocol.dart`](../../apps/mobile/lib/services/e2ee_protocol.dart). The required atomic session-store semantics and production acceptance gates are documented in [E2EE-SESSION-STORE.md](E2EE-SESSION-STORE.md). These are contracts only; there is no production crypto or transactional storage implementation yet.

## Next admissible integration path

1. Keep the current production dependency graph free of unapproved cryptography packages.
2. Define a narrow adapter contract for identity/prekey generation, bundle verification, session establishment, encrypt/decrypt, identity fingerprints and session persistence.
3. Evaluate implementations against all six targets, their native build provenance, license obligations and official Signal interoperability vectors before selecting one.
4. Design a transactional session store that can atomically persist ratchet state and message-processing outcomes. Do not retrofit the current key-value vault and call it transactional.
5. Add protocol-vector, tamper, replay, duplicate-delivery, out-of-order, concurrent-device, process-crash and key-change tests before wiring a composer.
6. Keep the composer disabled until the full path is reviewed and the security gates above pass.
