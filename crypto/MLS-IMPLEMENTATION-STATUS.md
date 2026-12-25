# MLS implementation status

This file records what is implemented in the shared Rust crate and what remains blocked. It is not a security certification.

## Implemented primitives

- OpenMLS 0.9.2 and support crates are pinned in the Rust workspace.
- The initial profile is MLS 1.0 ciphersuite 0x0001: X25519/HKDF-SHA256, AES-128-GCM, SHA-256 and Ed25519.
- A bounded identity helper creates a local Ed25519 signer and BasicCredential.
- A KeyPackage builder uses the same ciphersuite and credential.
- A local group factory creates an epoch-zero in-memory group.
- KeyPackage relay bytes have a non-empty 24 KiB validation boundary.
- The integration test contains a two-provider Welcome/join and application-message round trip.
- A state-store trait describes revisioned state commits and replay-marker semantics; its in-memory implementation is test-only.

## Not implemented

- The BasicCredential identity is not an authenticated account/device credential.
- Server attestation, proof-of-possession and pinned trust roots are absent.
- There is no production key-package publication/claim adapter from Rust.
- Native C ABI and WebAssembly API source now exists, with Dart FFI/JS-interop facades; generated binaries, runner packaging and target builds are not complete or verified.
- There is no platform secure-key provider or encrypted durable MLS state store.
- The group factory does not save or restore group state.
- Application-message operations are exposed by source-level adapters but are not connected to the app's production transport or durable state lifecycle.
- MLS Commit/Welcome relay orchestration and multi-device lifecycle are incomplete.
- Encrypted attachment key wrapping and ciphertext transfer are not integrated.
- No six-platform build/interoperability matrix or independent security review has passed.

## Release rule

E2EE_PRODUCTION_READY must remain false. Keep the composer and encrypted attachment upload disabled. Never substitute plaintext messaging when the MLS engine is unavailable. Refer to docs/decisions/E2EE-PRODUCTION-RELEASE-GATES.md for the complete release checklist.


## Shared Rust boundary hardening (2026-12-25)

- Added redacted Debug output for opaque application envelopes so envelope IDs and serialized ciphertext are never formatted into logs by the standard Debug implementation.
- Added a shared OpenMLS KeyPackage TLS serializer that enforces the same 24 KiB boundary before bytes are handed to the relay client.
- Clarified the durable store contract: group state and replay marker must commit atomically, survive crashes together, enforce monotonic revisions, and authenticate stored state.
- These changes remain protocol-boundary improvements. They do not implement platform key custody, production persistence, authenticated account/device credentials, or application message encryption.


## Transport envelope limit alignment (2026-12-25)

- The Rust application-envelope maximum now matches the API's 256 KiB binary payload limit.
- The API message DTO's Base64 character limit is tightened to 349,528 characters, the canonical Base64 representation of 256 KiB.
- Added Rust exact-boundary and one-byte-over tests, plus API service tests for the same byte boundary.
- This is transport validation only; the message controller still returns 503 until the reviewed MLS engine and production state lifecycle are integrated.


## API request-boundary hardening (2026-12-25)

- Added a reusable canonical Base64 validator. It rejects empty strings, invalid alphabet characters, whitespace, omitted padding, non-canonical pad bits, and values that do not round-trip byte-for-byte.
- Applied canonical Base64 validation to legacy device key registration/rotation, one-time prekeys, MLS KeyPackage publication, message envelopes, and MLS control-event payloads. Existing decoded-byte limits remain enforced by their service boundaries.
- Conversation participant and group-invite arrays now reject case-insensitive duplicate usernames at DTO validation as well as in service logic.
- Mute-expiry input now requires a valid ISO date string; explicit null remains supported to clear a mute.
- Added validator and DTO regression tests. These checks validate request syntax only; they do not verify cryptographic key authenticity or make the legacy key interfaces production E2EE.


## Client boundary repair and storage limits (2026-12-25)

- Repaired the Flutter MLS protocol boundary source: removed duplicated relay-event declarations and malformed UUID helper fragments so the file has one coherent implementation.
- Aligned Flutter MLS application envelopes with the API/Rust 256 KiB transport limit. The separate serialized group-state snapshot limit remains 16 MiB.
- MLS relay-event parsing now rejects decoded payloads above 256 KiB before constructing an event and continues to require canonical Base64 and a matching SHA-256 digest.
- The private-material vault now accepts 1 byte through 1 MiB per record, rejects oversized writes before encoding, and rejects oversized/non-canonical persisted Base64 before returning bytes.
- Added boundary regression coverage for 256 KiB application/control messages, 24 KiB KeyPackages, 16 MiB group snapshots, credential expiry, relay UUIDs/epochs/timestamps/cursors, and vault storage corruption/size/scope behavior.
- These are client-side input and storage-boundary improvements only. They do not implement an OpenMLS runtime, server credential attestation, or production key custody.


## Shared OpenMLS operation core

The Rust crate now exposes `engine::MlsEngine` backed by the pinned OpenMLS implementation. It provides real local BasicCredential/signing-key creation, serialized KeyPackage generation, group creation, Welcome-based group join (with ratchet tree), member addition with serialized Welcome/Commit output, explicit pending-Commit merge, and MLS application-message protect/unprotect. The Rust API now has native C ABI and WebAssembly source adapters plus conditional Flutter FFI/JS-interop facades. The generated native/WASM artifacts are not built or bundled in the Flutter runners. BasicCredential identities are not server-attested; group state is not persisted by this layer. Treat the core as an implementation milestone, not production E2EE readiness.


## Engine-wrapper integration coverage (2026-12-25)

- Added a two-client integration test that uses only the public `MlsEngine` wrapper for credential creation, KeyPackage generation, group creation, Welcome/Commit exchange, pending Commit merge, Welcome join, and authenticated application-message encryption/decryption.
- The test asserts the inviter's epoch does not advance until the caller explicitly merges the staged Commit, and checks both clients reach the same epoch authenticator after the join.
- Added fail-closed tests for empty plaintext, empty inbound data, malformed MLS application messages, and malformed KeyPackages.
- These are source-level integration tests; they have not been executed in this environment. Platform adapters, protected durable state, device attestation, and six-platform verification remain incomplete.


## Native and Web adapter source added (2026-12-25)

- Added a narrow C ABI around the shared OpenMLS engine for native embedding: session creation/destruction, KeyPackage generation, group creation, Welcome/Commit output, pending Commit merge, Welcome join, ratchet-tree export, and application encrypt/decrypt.
- Returned byte buffers are explicitly Rust-owned and have matching free functions. Calls return numeric status codes; no plaintext fallback or secret logging is provided.
- Added the optional wasm feature dependency and a browser-facing WebAssembly session API with equivalent protocol operations.
- Added ratchet-tree export to the common engine so joining clients can receive the public tree required by the Welcome flow.
- These are source-level Flutter adapter interfaces, not completed platform packaging. Native libraries still need target-specific Cargo builds and app bundling; Web needs the wasm-pack artifact. The adapters retain volatile in-memory state and are not production-ready.


## Native ABI and adapter contract tests (2026-12-25)

- Added a public C header and Rust ABI integration tests that exercise two native handles through group creation, KeyPackage exchange, Welcome join, ratchet-tree export, and authenticated message encryption/decryption.
- Added a target-specific native build helper and documented required platform toolchains and runner packaging.
- Dart FFI bindings now use pointer-based output-free functions to avoid passing C structs by value across Dart FFI.
- Tests and builds remain unexecuted. Platform runner packaging, protected state persistence, and identity attestation remain incomplete.


## Flutter native and Web runtime facades (2026-12-25)

- Added a conditional Dart runtime facade that selects native Dart FFI on Android/iOS/Windows/macOS/Linux and the WebAssembly JS-interop binding on Web.
- Added a Web loader that initializes the wasm-bindgen package and exposes the same KeyPackage, group, Welcome/Commit, ratchet-tree and application-message operations.
- Added a Flutter Web entrypoint and PWA manifest so the Web adapter has a defined loading surface.
- The generated wasm-pack package and native runner libraries are build artifacts and are not committed. This is an adapter source integration, not an enabled production message path; secure persistent state and authenticated device credentials remain release blockers.


## Adapter boundary correction (2026-12-25)

- Corrected the Web Dart JS-interop constructor declaration to bind the actual JavaScript factory function.
- Increased the explicit ratchet-tree transport bound to 16 MiB, matching the existing encrypted session snapshot ceiling; application messages remain capped at 256 KiB.
- Added a reproducible wasm-pack build helper. Generated WebAssembly artifacts remain build outputs, not checked-in binaries.


## Cross-target adapter API alignment (2026-12-25)

- Aligned the native and Web conditional Dart facades to expose the same asynchronous open() API.
- Added explicit size limits to Welcome, Commit and ratchet-tree handling at the shared Rust engine boundary, not only in Dart wrappers.
- Added staticlib output so iOS can link the Rust engine into the application binary.
- Platform packaging and compilation remain unverified; no production release gate is waived.


## Web bootstrap ordering (2026-12-25)

- The Flutter Web entrypoint now awaits the MLS JavaScript module loader before loading Flutter's bootstrap script, preventing a startup race where Dart could call the WebAssembly bridge before the global bridge is installed.


## Native FFI memory-boundary hardening (2026-12-25)

- The C ABI now rejects oversized input lengths before constructing Rust slices, with operation-specific identity, KeyPackage, Welcome/application and ratchet-tree limits.
- Native buffer-free functions clear their output structs before releasing allocations, making repeated calls with the same cleared struct harmless.
- Added an ABI regression test that passes an intentionally oversized length backed by a one-byte allocation; it is designed to prove length validation happens before dereference. Test not executed.


## Encrypted local-store integration (2026-12-25)

- Added a device-scoped 256-bit database-key creation/restoration path using the platform secure-storage plugin and a cryptographically secure random source. Calls are coalesced per vault instance; explicit key/account/device deletion invalidates the in-process key cache.
- Added an encrypted SQLite store factory that obtains its key from the vault, wipes the temporary key buffer after opening, and retains the fail-closed encrypted-SQLite requirement.
- Enforced 16 MiB MLS snapshot and 128-character replay identifier limits on writes, reads and snapshot construction. Added source-level tests for key persistence, concurrency, corruption, deletion and size boundaries; tests not run.
- This stores opaque application snapshots but does not yet serialize OpenMLS complete internal StorageProvider records. It is not yet connected to the Rust engine and does not remove the production release block.


## Secure-key lifecycle follow-up (2026-12-25)

- Database-key reads now return defensive copies so callers cannot mutate the cached key used by later opens.
- Explicit key/device/account deletion waits for in-flight key creation before deleting stored material, preventing a creation/deletion race from leaving a newly written orphan key.
- Restored the private-vault exact-size regression coverage and added key-copy isolation tests. Not executed.


## Documentation alignment (2026-12-25)

- Updated the Flutter and root project READMEs to distinguish the source-level OpenMLS runtime adapters from production integration, and to describe the new vault-backed encrypted snapshot-store factory accurately.
- The repository intentionally does not commit generated Flutter runner folders. The local setup scripts create them, but no platform-specific Rust library packaging or target build has been verified.


## In-memory key lifetime reduction (2026-12-25)

- The secure database-key loader now coalesces only in-flight requests and drops the completed Future from its cache, avoiding indefinite retention of the database key in a completed Future. The generated temporary key buffer is zeroed after the secure-storage round-trip. Dart heap zeroization cannot guarantee erasure of all runtime copies; platform secure storage remains the persistent key boundary.


## Sensitive native buffer lifecycle hardening (2026-12-25)

- Native Rust-owned output buffers are now zeroized before their allocations are released. This includes decrypted application plaintext returned through the C ABI.
- The Flutter FFI wrapper now clears temporary native allocations containing identities, KeyPackages, Welcome/ratchet-tree bytes, and application plaintext/ciphertext inputs before freeing them.
- This reduces residual sensitive bytes in process memory; it does not replace protected OpenMLS persistence, secure allocator guarantees, or platform memory protections.


## WebAssembly temporary-buffer cleanup (2026-12-25)

- The Web bridge now wipes temporary JavaScript typed arrays used for MLS identities, KeyPackages, Welcome/ratchet-tree inputs, application plaintext and ciphertext after synchronous calls.
- WebAssembly-owned output arrays are copied for the Dart caller and the temporary returned arrays are zeroed. The bridge also exposes the generated wasm-bindgen session destructor and the Dart close method invokes it exactly once.
- JavaScript/WASM memory management and garbage collection cannot guarantee erasure of every internal copy. This is memory-lifetime hardening, not durable MLS persistence or a production security certification.
