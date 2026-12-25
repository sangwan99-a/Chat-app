# Encrypted attachments

**Status: ciphertext-storage API implemented; end-to-end encrypted attachment sending is still gated and not release-ready.**

The API now has authenticated upload-intent, completion, download-link and delete endpoints backed by the repository's self-hosted MinIO service. The feature is disabled by default with `ATTACHMENTS_ENABLED=false`. Do not enable it until the E2EE client implementation and the release gates below pass. The API cannot distinguish ciphertext from plaintext and never claims to do so.

## Implemented transport

Base path: `/api/v1/conversations/:conversationId/attachments` (JWT bearer authentication required).

| Method | Path | Behavior |
|---|---|---|
| POST | `/` | Reserve a private object and return a 15-minute, single-object PUT URL. Body: `{"sizeBytes":12345}`. |
| POST | `/:attachmentId/complete` | HEAD-check object existence and exact reserved size, then mark it READY. |
| POST | `/:attachmentId/download` | Return a five-minute, object-specific download URL for READY objects. |
| DELETE | `/:attachmentId` | Delete an object owned by the authenticated uploader. |

- Maximum encrypted object size: 25 MiB.
- Per-uploader stored-byte quota: 500 MiB, checked while holding the account row lock.
- Upload slots expire after 15 minutes. Download links expire after five minutes.
- Upload uses `application/octet-stream`; the client sends the exact returned headers. The server verifies the stored object length during completion, which keeps the presigned request compatible with browser clients that cannot set `Content-Length` manually.
- Object keys are random UUID-based values. No filename, claimed media type, thumbnail, content hash, private key or plaintext metadata is stored.
- Storage bucket is private; the API uses server-only S3-compatible credentials. Signed URLs are bearer capabilities: never log or share them.
- Every create, complete and download operation verifies current active conversation membership. Only the uploader can delete through this endpoint.
- The API does not proxy file bytes, decrypt, transcode, scan, preview, index or inspect the payload.

## Local setup

Start the local stack with `docker compose up -d`. MinIO is available at `http://localhost:9000`; its console is at `http://localhost:9001`. Configure the API using `apps/api/.env.example` values for local development, run the Prisma migration and generate the client. The MinIO bucket `chat-attachments` must exist and remain private. Do not use the example credentials outside local development.

Set `ATTACHMENTS_ENABLED=true` only in an isolated development environment after the bucket and server credentials are configured. Production must use operator-managed self-hosted storage, TLS, strong secrets, private networking and backups.

## Client flow (picker and crypto contract added; implementation still gated)

1. Validate a selected file locally; encrypt the complete file and private manifest locally using the approved audited E2EE library.
2. Use the Flutter API transport to request an upload slot and PUT only ciphertext bytes to the returned URL with the exact returned headers.
3. Call completion and receive the opaque attachment ID.
4. Include that ID, encrypted manifest and wrapped attachment key only inside the recipient-specific E2EE message envelope.
5. The recipient obtains the opaque ID from the decrypted envelope, uses the Flutter API transport to download ciphertext, then authenticates/decrypts locally before rendering.

The Flutter API client now has bounded ciphertext-byte transport methods, The picker can stage a local file, and the E2EE interface defines ciphertext, encrypted private manifest and per-device key envelopes. These are contracts only: no production provider implements them, and upload/download UI, message-envelope references, streaming, integrity verification and message-deletion lifecycle remain unimplemented. The message composer remains disabled. Do not pass filenames or plaintext metadata to this API.

## Required before release

- Audited E2EE implementation and approved license/platform matrix for Android, iOS, Web, Windows, macOS and Linux.
- Client-side authenticated attachment encryption, encrypted filename/MIME/thumbnail metadata, key wrapping and cross-device interoperability.
- Client tests proving plaintext never reaches HTTP/storage paths and tampered ciphertext is rejected.
- Garbage collection for expired PENDING uploads and unreferenced READY objects; retention and message/account deletion semantics.
- Rate limiting, storage quota monitoring, restore testing, operational alerting and deployment-specific MinIO hardening.
- Independent security review of URL capability leakage, object substitution, replay, membership changes and metadata leakage.

No plaintext fallback is permitted. Local MinIO avoids a required third-party storage account or API key; it does not make production hosting, bandwidth, disks, backups or electricity free.
