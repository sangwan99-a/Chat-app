# Flutter client

Targets Android, iOS, Web, Windows, macOS and Linux.

## Run locally

```bash
flutter create --platforms=android,ios,web,windows,macos,linux .
flutter pub get
flutter run -d chrome --dart-define=API_BASE_URL=http://localhost:3000/api/v1
```

For the Android emulator use `http://10.0.2.2:3000/api/v1`. For a physical device use the development machine's LAN IP and allow the API port. If you use file sharing from an Android emulator or physical device, set `S3_ENDPOINT` to a host/LAN address reachable by that device (for example `http://10.0.2.2:9000` for the Android emulator, or the machine's LAN IP for a phone). Web builds require an API origin allowed by backend `CORS_ORIGINS`.

## Implemented

- Sign-up and sign-in against the NestJS API.
- Access-token storage using `flutter_secure_storage`.
- Session restoration through `GET /auth/me`.
- Searchable conversation list, direct and group conversations.
- Authenticated text messaging with REST history and Socket.IO realtime delivery.
- Read receipts, reactions, pins, message deletion and reconnect synchronization.
- Private MinIO file uploads/downloads (25 MiB per file) and local draft auto-save.
- API error and retry states.

## Security status

The current release is an authenticated server-side messaging MVP. Message text and uploaded file bytes are stored on the server and are not end-to-end encrypted. The OpenMLS/Rust code and device-key transport remain experimental and are not used by the message lifecycle. Do not describe the current app as E2EE-enabled.

Access tokens expire after 15 minutes. The Flutter client stores both access and refresh tokens with flutter_secure_storage, rotates refresh tokens automatically after an authenticated request receives 401, retries that request once, and revokes the refresh session on sign-out. Web secure storage requires HTTPS or localhost.


## Local E2EE private-material vault boundary

A separate `E2eePrivateMaterialVault` now provides account- and device-scoped read/write/delete operations over the platform secure-storage adapter. It stores opaque bytes for identity private keys, signed/one-time prekey private material, ratchet session state and a database-encryption-key category. Explicit `deleteDevice` and `deleteAccount` cleanup operations remove records by exact account/device prefix; these are intended for device removal/account deletion, not ordinary sign-out. Cleanup is sequential and best-effort: if the platform storage adapter fails midway, callers must treat cleanup as incomplete and retry/report it rather than assuming atomic deletion.

The vault is storage plumbing, not a cryptographic implementation or a security certification. It does not generate keys, encrypt data itself, derive sessions, validate key formats, implement crash-safe ratchet transactions, or provide cross-device recovery. Only pass private bytes from the approved crypto adapter. Never send vault contents to the backend. Before production use, validate each platform's actual storage guarantees, backup/restore behavior, device-unlock policy, web HTTPS/origin requirements, Linux secret-service availability, and desktop keychain integration. In-memory test storage is used only in unit tests.

## Native encrypted E2EE session-store prototype

A native-only prototype lives in `lib/services/sqlite_e2ee_session_store.dart`. It uses the `sqlite3` package configured with the SQLite3MultipleCiphers build hook, refuses to open when the cipher pragma is unavailable, applies a caller-supplied 32-byte key before schema access, and commits ratchet-state revisions plus processed-envelope markers in one `BEGIN IMMEDIATE` transaction. The key is not generated or stored by this class. It must be supplied by a future platform-specific key manager; no production key manager exists yet.

The store now has an openWithVault factory that creates/restores a device-scoped 256-bit key through flutter_secure_storage and wipes the temporary key buffer after opening. It enforces bounded opaque snapshots and replay IDs. It is still not connected to OpenMLS's internal StorageProvider records, the Rust engine or the production message lifecycle. Tests cover persistence across reopen, encrypted-file header behavior, wrong-key failure, revision conflicts, duplicate envelopes, independent connections and deletion. Web is intentionally unsupported by this native class; encrypted WASM storage and browser key custody require a separate implementation and review. The minimum Dart SDK is now 3.10 because the selected sqlite3 release requires it.

## Device key API transport (public material only)

The Flutter API client now exposes transport methods for authenticated device registration, listing this account's active devices, uploading one-time prekeys, and retrieving a user's public key bundles. These methods are plumbing only: they do not generate keys, create sessions, verify signatures, or establish trust.

Only public protocol material produced by the eventual reviewed cryptography implementation may be passed to `registerDevice` or `uploadOneTimePreKeys`. Never pass private identity keys, private prekeys, session state, recovery secrets, plaintext, or locally encrypted storage blobs to the API. Before using a fetched bundle, the client must verify its signed-prekey signature and authenticate the identity key through the user-verification flow. The server currently returns public bundle data but does not validate its cryptographic signatures.

No production UI currently calls these registration methods; device registration remains blocked until the approved cryptography library, secure private-key storage, device lifecycle, and peer-verification flows are implemented and tested.

## Realtime Flutter client

The client connects to the `/realtime` Socket.IO namespace with its bearer access token, joins the selected conversation, listens for `message:new`, and refreshes REST history after reconnect. The thread UI displays server-readable text and file messages. New messages are stored by the API and broadcast through the transactional outbox. Message content is not end-to-end encrypted.

## Native platform generation

The repository contains the shared Flutter `lib/`, `test/` and package manifest; generated platform runners are created locally to avoid committing machine/toolchain-specific scaffolding. From this directory, generate the six platform runners before attempting device builds:

```bash
flutter create --platforms=android,ios,web,windows,macos,linux .
```

This creates the Android Gradle/manifest, iOS Runner, Web, Windows, macOS and Linux runner files needed for platform-specific configuration; it does not replace the app's Dart source. The repository's one-command setup scripts run this command automatically. Native builds still require the matching platform SDK and host operating system.

## Notifications

No third-party push SDK or Firebase project is required. The app receives realtime messages while connected and synchronizes history after reconnect. Background push notifications are not enabled: reliable delivery on iOS and many Android configurations depends on platform push infrastructure or vendor credentials. We will not add an account-dependent provider under the current zero-account requirement.


## File attachment transfer

The conversation composer supports a cross-platform file picker, a staged-file preview, a 25 MiB size guard, upload through a short-lived private MinIO URL, FILE message metadata, and download/save through the platform file picker. The file bytes and display metadata are server-readable and are not end-to-end encrypted. The full file is held in memory during transfer; streaming/resumable transfer is deferred.


## OpenMLS runtime adapter source (not yet release-enabled)

The shared OpenMLS engine is exposed through a native C ABI and a WebAssembly adapter source. Flutter selects the Dart FFI or JS-interop facade through lib/services/mls_runtime.dart. The native library must be compiled and packaged by each generated platform runner; the Web wasm-pack package must be generated before Web builds. The current Rust session provider is still in-memory, so process restarts lose MLS state. The encrypted SQLite store above is not yet an OpenMLS StorageProvider. OpenMLS remains experimental and is not a dependency of the current MVP message lifecycle. Durable MLS storage, server-attested device credentials and interoperability tests are deferred.


## Session sign-out ordering

The Flutter API client waits for an already-running refresh-token rotation before revoking the resulting current refresh token during sign-out. It blocks new refresh attempts while sign-out is in progress and clears local access/refresh credentials even when the logout request cannot reach the server. A failed network logout can leave the server-side refresh session active until expiry or server-side revocation; local sign-out is still completed.


Concurrent sign-out calls share the same in-flight operation: every caller waits until the single server revocation attempt and local credential clearing have completed. Realtime token retrieval rechecks sign-out state after asynchronous secure-storage reads so it does not hand a credential to a new handshake during sign-out.
