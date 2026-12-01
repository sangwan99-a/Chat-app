# Encrypted attachment design

**Status: specification only. No attachment endpoint or client encryption is implemented.**

This design is constrained by [the zero-cost/no-new-account policy](FREE-FIRST.md) and the E2EE security boundary. The secure message composer and attachment picker must remain disabled until a supported, reviewed client cryptography implementation is integrated and tested.

## Security invariants

1. The sender's device encrypts the complete attachment before any network request. The API, MinIO, logs, administrators and other infrastructure must never receive plaintext file bytes, thumbnails, previews, filenames or private attachment keys.
2. The attachment key and authenticated manifest are delivered only inside the recipient-specific E2EE message envelope. They must never appear in an upload URL, object key, HTTP header, database row or server log.
3. The server treats the uploaded object as opaque bytes. It does not decrypt, transcode, inspect, index or generate previews.
4. Use the authenticated encryption and key-wrapping mechanisms supplied by the selected audited E2EE library. Do not invent a cipher, key derivation scheme, nonce format or custom cryptographic protocol.
5. If encryption, authentication or integrity verification fails on a receiving device, reject the attachment and show a safe error. Never silently display partial or unauthenticated content.

## Intended upload flow

1. The client validates the selected file locally and enforces a documented maximum encrypted object size.
2. The client encrypts the file locally using the approved attachment-encryption design from the selected E2EE implementation. Any filename, MIME type, dimensions, duration, thumbnail and other descriptive metadata that should remain private are encrypted too.
3. The authenticated client requests an upload slot for a conversation. The API verifies active membership, applies per-user and per-conversation quotas, and creates an unpredictable opaque object identifier.
4. The API returns a short-lived, narrowly scoped upload URL for the local/self-hosted MinIO bucket. The URL grants access only to the one generated object and the required method. MinIO root credentials never leave the server.
5. The client uploads ciphertext bytes directly to MinIO using that URL. The API does not proxy or buffer file content.
6. The client sends a normal E2EE message envelope containing the opaque attachment reference and encrypted manifest/key material. The message API persists only the envelope and opaque reference.
7. A recipient first fetches the message envelope through the authenticated API, then requests a short-lived download URL after the API verifies current conversation membership.
8. The recipient downloads ciphertext and decrypts/verifies it locally. The server cannot validate the plaintext, filename or claimed media type.

## Metadata and storage rules

- Use random, non-semantic object identifiers; never derive object paths from usernames, conversation titles, filenames or user IDs.
- Keep bucket private. Disable anonymous listing and public object access.
- Do not store original filenames, plaintext MIME types, captions, thumbnails, media duration, GPS/EXIF or plaintext hashes in server metadata.
- Store only the minimum operational metadata needed: opaque object ID, owning conversation reference, ciphertext byte length, creation/expiry timestamps and lifecycle state.
- Avoid logging signed URLs, authorization headers, object contents or attachment manifests. Redact query strings from request logs because signed URLs are bearer capabilities.
- Set short upload/download URL expiries, strict maximum object sizes, quotas, upload completion checks and cleanup for abandoned uploads.
- Verify object ownership and active conversation membership for every create, finalize, fetch and delete operation. Revoked or departed members must not gain new download authorization.
- Use TLS for all non-local traffic. MinIO credentials and signing secrets stay in server-side environment configuration and are never committed.

## Abuse, reliability and lifecycle

- Apply rate limits and storage quotas before issuing upload URLs; enforce the maximum object size at the storage boundary as well as in the client.
- Treat client-provided content type, filename, size claims and checksums as untrusted.
- A successful object upload is not a delivered message. Only a committed message envelope makes the attachment reference visible in conversation history.
- Make upload finalization idempotent. Expire incomplete uploads and garbage-collect unreferenced objects after a grace period.
- Define deletion semantics for message deletion, conversation deletion, account/device revocation and retention before production.
- Back up encrypted objects and database metadata consistently; test restore procedures. Losing an attachment key must not be recoverable by the server.

## Zero-cost deployment

Development uses the repository's local MinIO container. Production should use self-hosted MinIO or another compatible self-hosted object store on hardware the operator controls. This avoids a required cloud-storage account or API key, but does not make public hosting, bandwidth, disks, backups, electricity or domain registration free.

## Implementation gates

Do not implement upload endpoints or enable the UI until all gates are satisfied:

- A compatible, maintained, independently reviewed E2EE library is selected for every supported target (Android, iOS, Web, Windows, macOS and Linux).
- Attachment encryption, key delivery, authenticated manifest format, streaming/large-file behavior and integrity verification are specified against that library.
- Threat model covers malicious uploaders, URL leakage, object substitution, replay, membership changes, storage compromise and metadata leakage.
- API tests prove that only active members can obtain scoped URLs and that quotas, expiry and cleanup are enforced.
- Client tests prove plaintext never enters HTTP/storage paths and tampered ciphertext is rejected.
- Dependency license, platform support and build reproducibility pass the project's free-first review.
