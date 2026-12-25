# Native OpenMLS adapter integration

The Rust crate now has a versioned C ABI and a matching Dart FFI wrapper at
apps/mobile/lib/services/native_mls_bindings.dart. The ABI is shared by Android,
iOS, Windows, macOS and Linux. It implements identity creation, KeyPackage
generation, group creation, Welcome/Commit generation, explicit Commit merge,
Welcome join, ratchet-tree export and application-message encryption/decryption.

## Native build

Run scripts/build-mls-native.sh with the Rust target triple. The Rust target and
platform linker/toolchain must be installed. Android builds require the Android
NDK linker configuration; Apple targets require Xcode; Windows MSVC targets
require the Visual Studio C++ toolchain. Copy/package the resulting cdylib in
the platform runner so DynamicLibrary can load it. iOS must link the generated libchat_mls.a static
library into the app binary so DynamicLibrary.process() can resolve the
symbols. This repository does not yet automate those runner-specific packaging
steps.

## ABI contract

See crypto/include/chat_mls.h. Calls on a session are single-threaded and must
be serialized. Never share one opaque handle concurrently. Inputs must be
valid readable memory for their supplied length. Every returned ChatMlsBuffer
or ChatMlsBufferPair must be freed exactly once by its matching function.
Numeric status codes intentionally avoid returning private diagnostic strings.

## Web build

Install wasm-pack and run:

    cd crypto/crates/chat-mls
    wasm-pack build --release --target web --features wasm --out-dir ../../../apps/mobile/web/pkg

The generated WebAssembly module uses the same OpenMLS engine and ciphersuite.
The Dart Web JS-interop wrapper is in apps/mobile/lib/services/web_mls_bindings.dart;
the loader is in apps/mobile/web/mls_bridge.js and is loaded by the Flutter Web
entrypoint. The generated wasm-pack package must be built before the Web app runs.

## Security limitations

These adapters currently keep provider and group state in process memory.
They do not persist/restore OpenMLS storage, protect snapshots with the
platform vault, attest account/device credentials, verify server-signed
KeyPackages, or provide crash-safe epoch transitions. Do not enable production
messaging or attachment uploads until these are implemented and reviewed.
