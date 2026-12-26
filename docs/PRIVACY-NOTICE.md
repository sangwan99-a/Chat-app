# Privacy notice

## What Chat stores

Chat stores account identifiers and profile information, authentication/session records, device installations, conversation membership and settings, message content, message events and receipts, and attachment metadata. Private attachments are stored in the configured S3-compatible object store.

## Message and file confidentiality

**This MVP does not provide end-to-end encryption.** Message text and file contents are sent to the Chat API and stored server-side. Non-deleted legacy encrypted message payloads, if present, may be included as opaque bytes in account exports; deleted-message payload bytes are excluded. Conversation members can access content shared with them. The server operator, hosting provider, and people with authorized access to the API, database, object storage, logs, or backups may be able to access stored content.

The experimental OpenMLS code in this repository is not used by the MVP messaging path and must not be treated as active protection.

## File transfers

The API checks conversation membership and attachment ownership before issuing short-lived object-storage upload or download URLs. Attachments are stored in a private bucket and download responses are configured as opaque attachments. These controls do not make file contents end-to-end encrypted.

## Connection security

A deployed instance must use HTTPS for client-to-API traffic and HTTPS for both internal and client-facing object-storage endpoints. TLS protects traffic in transit; it does not prevent the server from reading content after it is received.

## Account export

The authenticated account export includes profile, conversation metadata, and available message and attachment records, subject to documented export limits. Exports can contain sensitive information and should be saved only to a trusted location.

## Deployment responsibility

This is self-hostable software. The operator is responsible for access controls, secret management, database and object-storage security, backups, retention, monitoring, and applicable privacy obligations. Do not use a public or untrusted deployment for sensitive conversations.

## Scope

This notice describes the current MVP behavior. Push notifications, account recovery, and end-to-end encryption are not included in the current release scope.
