# Shared Rust MLS engine

This workspace is the single cryptographic implementation boundary for all six Chat clients.

## Pinned protocol baseline

- OpenMLS: `=0.9.2` (MIT)
- `openmls_basic_credential`: `=0.6.0` (MIT)
- `openmls_rust_crypto`: `=0.6.0` (MIT)
- `openmls_traits`: `=0.6.0` (MIT)
- MLS: RFC 9420, version 1.0
- Initial ciphersuite: `MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519` (0x0001)

The 0.9.2 release is deliberately pinned as a stable integration baseline rather than adopting a newer release before its API and platform matrix have been independently validated. Upgrades require cross-platform interoperability tests and a dependency/license review.

## Workspace

```sh
cd crypto
cargo test --workspace
cargo check --workspace
rustup target add wasm32-unknown-unknown
cargo check -p chat-mls --features wasm --target wasm32-unknown-unknown
```

The WASM command enables OpenMLS' JavaScript-specific support only for the Web build. Native targets do not inherit that feature. Android and Apple builds additionally require their respective Rust targets and native toolchains.

## Platform adapter plan

| Client | Adapter boundary |
|---|---|
| Android | Dart FFI over the shared Rust C ABI (runner packaging pending) |
| iOS | Dart FFI over linked Rust static library (runner packaging pending) |
| Web | wasm-bindgen + Dart JS interop (generated package build pending) |
| Windows | Dart FFI over the shared Rust C ABI (runner packaging pending) |
| macOS | Dart FFI over the shared Rust C ABI (runner packaging pending) |
| Linux | Dart FFI over the shared Rust C ABI (runner packaging pending) |

Only the adapter and secret-storage implementation may vary. MLS version, ciphersuite, credentials, key-package policy, group state transitions and message serialization must remain interoperable.

## Security status

**Not production-ready.** The shared Rust engine now implements local credentials, KeyPackages, group operations, Welcome/Commit handling and application protect/unprotect, with native C ABI and WebAssembly adapter source plus Dart runtime facades. These adapters are not yet built/bundled in the six Flutter runners, and they do not persist/restore MLS state or provide authenticated account/device identity and secure platform key custody. They must not be used to enable the message composer or attachment uploads.

Do not add debug features that print MLS secrets or message contents. Do not store MLS state in plaintext SQLite, browser localStorage, logs or server-side storage. No plaintext fallback is permitted.


## Implemented OpenMLS construction layer

The Rust crate now contains a small OpenMLS-backed identity/key-package construction layer:

- `identity::create_basic_credential` creates an Ed25519 signing key and a bounded `BasicCredential` for the pinned RFC 9420 ciphersuite.
- `identity::build_key_package` builds a KeyPackage using that credential and signer.
- `identity::create_group` creates a local epoch-zero MLS group with the pinned profile.
- `identity::validate_key_package_bytes` enforces the shared non-empty 24 KiB relay boundary.
- The in-memory two-client test continues to exercise Welcome/join and authenticated application-message exchange; a focused test now covers the shared construction helpers.

These functions are protocol primitives, not production identity. A BasicCredential does not prove account ownership, a KeyPackage is not trusted until its server attestation and proof-of-possession are verified, and the Rust crate is not yet connected to platform key custody or durable group state. The application must keep message sending and encrypted attachment upload disabled until every release gate in `docs/decisions/E2EE-PRODUCTION-RELEASE-GATES.md` passes.


## OpenMLS operation layer

`chat_mls::engine::MlsEngine` now wraps real OpenMLS operations for local identity creation, KeyPackage generation, group creation, authenticated Welcome join, membership addition, pending Commit merge, application-message encryption and authenticated decryption. The engine is Rust-only at this stage: native FFI/WASM adapters, authenticated device attestation, protected durable group-state storage and crash-safe commit orchestration remain release blockers. The application must not activate messaging until those adapters and persistence guarantees are implemented and verified.


## Engine-wrapper integration tests

The Rust integration suite now exercises the public `MlsEngine` wrapper end-to-end with two independent OpenMLS providers: KeyPackage creation, group membership Commit/Welcome, explicit Commit merge, Welcome join with the ratchet tree, and authenticated application-message round trip. Validation tests cover empty plaintext and malformed inbound messages. These tests are source coverage only until executed on the supported Rust targets; this does not complete Flutter FFI/WASM adapters, secure persistence, or production identity attestation.


## Native C ABI and WebAssembly adapters

The crate exposes a narrow native C ABI in src/ffi.rs and an optional browser API in src/wasm.rs (enable with --features wasm). Native consumers must serialize calls per session handle and release every returned buffer with the matching free function. The ABI reports status codes and never logs message content or private material.

The WebAssembly session API uses the same OpenMLS engine and ciphersuite. Both adapters are volatile-session interfaces only: they do not serialize/restore group state, attest device credentials, or provide platform secure storage. Build and bundle native libraries for each target and generate the WASM package before enabling any Flutter UI integration.


## Native Flutter binding

The Dart native FFI surface is in apps/mobile/lib/services/native_mls_bindings.dart.
The matching C ABI declaration is in crypto/include/chat_mls.h. Use
scripts/build-mls-native.sh with the target triple to build the Rust cdylib.
Platform runner packaging is described in docs/OPENMLS-PLATFORM-INTEGRATION.md.
