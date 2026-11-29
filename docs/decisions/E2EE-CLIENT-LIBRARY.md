# E2EE client cryptography decision

**Status: protocol integration blocked on a deliberate dependency and licensing review.**

## Requirements

- Signal Protocol session establishment and Double Ratchet message encryption.
- Durable per-device identity, signed prekey, one-time prekey, and session stores.
- Peer identity / safety-number verification and changed-key warnings.
- All product platforms: Android, iOS, Web, Windows, macOS and Linux.
- No private keys, session secrets or plaintext on the API.
- Reproducible builds, security review, protocol interoperability tests and documented third-party notices.

## Candidate assessment (2026-11-29)

### `libsignal` Dart wrapper

The pub.dev `libsignal` package currently advertises Dart FFI bindings to Signal's Rust implementation and support for Android, iOS, macOS, Linux, Windows and Web/WASM. Its current package metadata says Dart SDK 3.10+, Windows x64 only, and AGPL-3.0 licensing. The bundled upstream Signal library is also AGPL-3.0. The package publisher is not verified, and its low adoption means the wrapper itself needs an independent code and release review before production use.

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
