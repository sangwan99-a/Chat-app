# ADR-0001: Signal Protocol implementation for E2EE

- Status: Evaluation required before dependency adoption
- Date: 2026-11-28

## Context

Chat targets Android, iOS, Web, Windows, macOS and Linux. We must not implement cryptographic primitives or a custom ratchet. The preferred protocol family is the Signal Protocol with X3DH/PQXDH session setup and Double Ratchet, plus a group sender-key design where appropriate.

## Candidate

The Dart package libsignal (pub.dev 9.0.1, released 2026-11-11) wraps Signal's Rust libsignal through Flutter Rust Bridge. Its published platform matrix lists Android, iOS, Linux, macOS, Web and Windows support; Windows is x64-only, and the package requires Dart 3.10. It exposes session, prekey, group and sealed-sender APIs.

## Adoption blockers

1. The package and bundled Signal library are AGPL-3.0 (with a stated app-store exception for the wrapper package). This has material source-distribution and commercial licensing implications. Obtain a legal compatibility review before shipping it or selecting an alternative.
2. The package's Windows support is x64-only; Windows ARM is not supported. Confirm that this limitation is acceptable or define a supported fallback before promising every architecture.
3. The Flutter package currently declares Dart SDK `>=3.10.0 <4.0.0`, matching the assessed wrapper's stated minimum. SDK compatibility alone does not resolve its licensing, platform, provenance or security-review blockers.
4. Independently audit package provenance, upstream compatibility, native artifact verification, maintenance and security advisories at the time of adoption.

## Decision

Do not write custom cryptography and do not add an E2EE dependency until the licensing and platform constraints above are resolved. Keep the server protocol-agnostic: it stores only public key material and ciphertext. The product must not be described as E2EE-enabled until the client implementation and security review are complete.

## References

- https://pub.dev/packages/libsignal
- https://github.com/signalapp/libsignal
