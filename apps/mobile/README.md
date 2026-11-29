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


## Realtime Flutter client

The client connects to the `/realtime` Socket.IO namespace with its bearer access token, joins the selected conversation, listens for `message:new`, and refreshes REST history after reconnect. The thread UI displays envelope metadata only; it intentionally does not decode or display payloads as plaintext. The API cannot cryptographically verify that a submitted base64 payload is ciphertext. Message composition remains disabled until verified client-side encryption keys and a reviewed protocol implementation are available.
