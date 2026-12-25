# File attachments (MVP)

**Status: standard server-side file upload and download are implemented. Files are not end-to-end encrypted.**

The API uses private MinIO/S3-compatible storage and short-lived signed URLs. `S3_ENDPOINT` is the API-to-storage endpoint; `S3_PUBLIC_ENDPOINT` is the client-visible host embedded in signed URLs. The feature is controlled by `ATTACHMENTS_ENABLED=true` and requires the S3 endpoint and credentials to be configured.

## Endpoints

Base path: `/api/v1/conversations/:conversationId/attachments` (JWT bearer authentication required).

| Method | Path | Behavior |
|---|---|---|
| POST | `/` | Reserve a private object and return a 15-minute PUT URL. Body: `{"sizeBytes":12345}`. |
| POST | `/:attachmentId/complete` | Verify object existence and exact reserved size, then mark READY. |
| POST | `/:attachmentId/download` | Return a five-minute download URL for a READY object. |
| DELETE | `/:attachmentId` | Delete an object owned by the authenticated uploader. |

- Maximum object size: 25 MiB.
- Per-uploader storage quota: 500 MiB. READY objects, unexpired upload reservations, and objects awaiting deletion all count toward quota; a failed storage deletion does not free quota while bytes may still exist.
- Upload slots expire after 15 minutes; download links expire after five minutes.
- Every operation verifies active conversation membership; only the uploader can delete. Once a FILE message references an upload, the attachment cannot be deleted independently; delete the sent message instead. The delete operation locks the attachment row against concurrent FILE-message creation, and the cleanup worker preserves referenced objects.
- User deletion first commits a durable `DELETING` state, then removes the object outside the database transaction. If storage is temporarily unavailable or the API exits mid-delete, the scheduled cleanup worker retries the object deletion and removes the row after success. A temporary storage failure may return `503` while the deletion remains queued.
- The Flutter client uploads selected file bytes and sends the attachment ID and display metadata in a FILE message.
- The API can read uploaded file bytes. Do not describe this as private end-to-end encrypted storage.

## Local development

Run `docker compose up -d`. MinIO is available at `http://localhost:9000` and its console at `http://localhost:9001`. The development environment enables attachments and uses local example credentials. For Android emulator or physical-device transfers, configure `S3_PUBLIC_ENDPOINT` to an address reachable from the device and restart the API after changing it. Use `http://10.0.2.2:9000` for an Android emulator or the development machine's LAN IP for a physical phone. Keep `S3_ENDPOINT=http://minio:9000` for API-to-MinIO traffic inside Docker; the Docker-only hostname `minio` is not reachable from the phone. These credentials are only for local development and must not be reused in a shared deployment.

For a real deployment, use HTTPS, strong operator-managed S3 credentials, private buckets/networking, backups and storage monitoring. No third-party account or user-supplied API key is required for the local stack.

## Deferred

End-to-end encrypted file encryption, encrypted filenames/metadata, recipient key wrapping, streaming previews and cryptographic integrity checks are deferred with E2EE. Files in this MVP are server-readable.
