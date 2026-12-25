# E2EE implementation reassessment — 2026-12-25

**Historical assessment: production E2EE was not ready. Current product decision: defer E2EE and ship a server-readable MVP first.** This file preserves the earlier crypto-library assessment for a future E2EE phase; it does not describe the active MVP message path.

## Product acceptance requirements

The app targets Android, iOS, Web, Windows, macOS and Linux. A production implementation must provide authenticated peer identity, prekey/session establishment, forward-secret ratcheting, replay and downgrade resistance, durable crash-safe state, encrypted attachments, multi-device delivery, and interoperability tests. It must build and behave securely on all six targets. The API must never receive plaintext or private key material. No plaintext fallback is permitted.

## Candidate review

### `libsignal` Dart wrapper 9.1.0

The current pub.dev release advertises all six platform families, but its published license is AGPL-3.0 and the bundled upstream Signal library is also AGPL-3.0. The package documentation says its app-store exception applies to the wrapper code only, not the bundled upstream binaries. The package also uses precompiled native libraries and a Rust/WASM bridge; build provenance, transitive notices, architecture coverage, reproducibility and runtime security still require project-specific review. The advertised web target is dart2js only; dart2wasm is explicitly unsupported in the current docs.

**Disposition:** do not add without an explicit legal decision accepting the actual bundled licenses and a completed artifact/platform review. The package being free to download does not make its license permissive.

Sources:
- https://pub.dev/packages/libsignal
- https://pub.dev/packages/libsignal/changelog
- https://github.com/signalapp/libsignal

### `dart_signal_protocol` 0.6.0

The current package documentation now states Apache-2.0 licensing from 0.4.1 onward, so the previous assessment that all versions were AGPL-3.0 is stale. This is a positive licensing change, but it does not make the package production-ready for this app.

The package's own security status says the directly consumed pub package has no verified production deployment and no independent third-party audit; external audit is planned without a date. Its maintainers document important caller-responsibility requirements, including durable consumed-envelope records, persistent verified-identity records and account-signed identity bindings. The package's high-level `SignalProtocolService` imports `dart:io` and therefore does not build for Flutter Web. The docs also state that Sealed Sender's 64-bit timestamp handling is not usable on Web as implemented. Its wire format uses `SnowChat_*` HKDF labels and is not interoperable with libsignal. The library also requires the app/server to provide account-key identity binding and related identity-directory support; the existing API currently stores ordinary device identity/prekey fields and does not implement that binding protocol.

**Disposition:** not suitable as the single production engine for the six-platform product. It could be reconsidered only after an independently reviewed web implementation, server identity-binding support, durable platform stores and a deliberate decision to use its non-libsignal wire protocol.

Sources:
- https://pub.dev/documentation/dart_signal_protocol/latest/
- https://pub.dev/packages/dart_signal_protocol
- https://signal.org/docs/

### Official Signal `libsignal`

Signal's upstream README identifies Java, Swift and TypeScript as the product-facing APIs and explicitly says external use is unsupported. This is not a drop-in Flutter/Web solution; a supported six-platform integration would require us to own native bindings and a separate web strategy.

Source:
- https://github.com/signalapp/libsignal

## Repository integration status

The current MVP intentionally differs from the E2EE architecture assessed above:
- Authenticated plain-text messages are enabled and stored server-side.
- Private MinIO/S3-compatible file transfer is enabled by configuration and files are server-readable.
- Flutter exposes the normal chat composer and attachment flow.
- The API does not use the experimental MLS engine to encrypt active MVP messages.
- E2EE, encrypted attachments, and cryptographic peer verification are deferred; users must be told that the server can read message and file content.

The repository still contains experimental Flutter E2EE interfaces, a native encrypted SQLite session-store prototype, private-material vault code, public device/prekey transport, and peer identity roster primitives. These components are not connected as a production encryption path.

Still missing:
1. A production crypto provider selected for all six platforms.
2. Account identity key lifecycle and server-supported identity binding, or a reviewed alternative that meets the threat model.
3. Real key generation, signature validation, session establishment, encrypt/decrypt and ratchet state integration.
4. Platform-specific durable encrypted stores and key managers, including Web.
5. Multi-device recipient fan-out and authenticated message envelope format.
6. Encrypted attachment encryption/decryption, manifest authentication, per-device key wrapping and streaming.
7. Safety-number / QR verification and key-change recovery UX.
8. Cross-platform protocol vectors, interoperability, tamper/replay/out-of-order/concurrency/crash tests and independent security review.

## Future E2EE release gate

The current MVP composer and ordinary file transfer are enabled without E2EE. Do not label these messages or files encrypted end-to-end. If E2EE is resumed, do not enable an E2EE mode until every required platform has a working provider and persistent store, peer identity is authenticated, all messages and attachments are encrypted locally, and the test/security review gates pass. A package compiling on a platform is not proof of cryptographic correctness. Base64 encoding, opaque API fields, or an interface implementation are not proof that content is ciphertext.

**Conclusion:** E2EE is deferred, not complete. The MVP is a separate server-readable product scope; a future E2EE mode must satisfy the six-platform requirements before it is advertised or enabled.