# Flutter client

Targets Android, iOS, Web, Windows, macOS and Linux.

## Run locally

```bash
flutter pub get
flutter run --dart-define=API_BASE_URL=http://localhost:3000/api/v1
```

For the Android emulator use `http://10.0.2.2:3000/api/v1`. For a physical device use the development machine's LAN IP and allow the API port. Web builds require an API origin allowed by backend `CORS_ORIGINS`.

## Implemented

- Sign-up and sign-in against the NestJS API.
- Access-token storage using `flutter_secure_storage`.
- Session restoration through `GET /auth/me`.
- Conversation list and direct-conversation creation.
- API error and retry states.

## Security status

Signal Protocol, device identity/prekey generation, peer identity verification, encrypted message composition/decryption and encrypted attachments are not implemented yet. The current conversation list is metadata-only. Do not send plaintext through the ciphertext message endpoint or describe this client as E2EE-ready until the audited cryptography milestone is completed.

Access tokens expire after 15 minutes. The Flutter client stores both access and refresh tokens with flutter_secure_storage, rotates refresh tokens automatically after an authenticated request receives 401, retries that request once, and revokes the refresh session on sign-out. Web secure storage requires HTTPS or localhost.


## Local E2EE private-material vault boundary

A separate `E2eePrivateMaterialVault` now provides account- and device-scoped read/write/delete operations over the platform secure-storage adapter. It stores opaque bytes for identity private keys, signed/one-time prekey private material and ratchet session state. It is intentionally not connected to device registration, push, message APIs or the UI because no reviewed Signal implementation has been selected.

The vault is storage plumbing, not a cryptographic implementation or a security certification. It does not generate keys, encrypt data itself, derive sessions, validate key formats, implement crash-safe ratchet transactions, or provide cross-device recovery. Only pass private bytes from the approved crypto adapter. Never send vault contents to the backend. Before production use, validate each platform's actual storage guarantees, backup/restore behavior, device-unlock policy, web HTTPS/origin requirements, Linux secret-service availability, and desktop keychain integration. In-memory test storage is used only in unit tests.

## Device key API transport (public material only)

The Flutter API client now exposes transport methods for authenticated device registration, listing this account's active devices, uploading one-time prekeys, and retrieving a user's public key bundles. These methods are plumbing only: they do not generate keys, create sessions, verify signatures, or establish trust.

Only public protocol material produced by the eventual reviewed cryptography implementation may be passed to `registerDevice` or `uploadOneTimePreKeys`. Never pass private identity keys, private prekeys, session state, recovery secrets, plaintext, or locally encrypted storage blobs to the API. Before using a fetched bundle, the client must verify its signed-prekey signature and authenticate the identity key through the user-verification flow. The server currently returns public bundle data but does not validate its cryptographic signatures.

No production UI currently calls these registration methods; device registration remains blocked until the approved cryptography library, secure private-key storage, device lifecycle, and peer-verification flows are implemented and tested.

## Realtime Flutter client

The client connects to the `/realtime` Socket.IO namespace with its bearer access token, joins the selected conversation, listens for `message:new`, and refreshes REST history after reconnect. The thread UI displays envelope metadata only; it intentionally does not decode or display payloads as plaintext. The API cannot cryptographically verify that a submitted base64 payload is ciphertext. Message composition remains disabled until verified client-side encryption keys and a reviewed protocol implementation are available.

## Native platform generation

The repository currently contains the shared Flutter `lib/`, `test/` and package manifest, but does not yet check in generated native platform folders. From this directory, generate the six platform runners before attempting device builds:

```bash
flutter create --platforms=android,ios,web,windows,macos,linux .
```

Review the generated changes before committing them. This creates the Android Gradle/manifest and iOS Runner files needed for platform-specific configuration; do not replace the app's existing Dart source.

## Firebase client notifications (Android/iOS scaffold)

The Flutter app initializes Firebase Messaging only on Android and iOS when native Firebase configuration is present. Foreground and background data messages display a generic local alert ("New message" / "Open Chat to view your message"); message text, ciphertext, attachments and keys are never included in notification UI. If Firebase is not configured, startup continues normally with push disabled.

Before enabling push on devices:

1. Create a Firebase project and register the Android application using the exact application ID in the Android Gradle project; download `google-services.json` into `android/app/`.
2. Register the iOS bundle identifier; add `GoogleService-Info.plist` to the Runner target in Xcode.
3. Enable Firebase Cloud Messaging and configure APNs credentials for iOS.
4. Run `flutter pub get`, then build and test on real Android and iOS devices.
5. After a device has been registered with real client-generated identity keys, bind its token by calling `PushNotificationService.instance.bindRegisteredDevice(api: chatApi, deviceId: registeredDeviceId)`. The service uploads the current token and re-uploads it after FCM token refresh. Call `unbindRegisteredDevice()` before signing out or revoking that device. The API's push-token endpoint requires an active device record. Do not create placeholder identity keys to bypass this security boundary.

Web requires generated FirebaseOptions plus an FCM service worker; desktop push integrations are not enabled by this milestone.
