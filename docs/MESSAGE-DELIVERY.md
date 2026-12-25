# Message delivery and receipts

- PostgreSQL is the durable source of truth. Socket.IO events are notifications, never proof of delivery.
- Clients submit a receipt only after the encrypted envelope has been accepted by that device (delivered) or after the user has viewed the message (read).
- Receipt writes are authenticated, require active conversation membership, and reject receipts for messages sent by the same user.
- Receipt rows are unique per message and recipient account (not per device). A read on any device marks the message read for that account on all devices. A read receipt also sets deliveredAt; a later delivered event never clears readAt.
- The API stores no plaintext or content-derived read metadata. Clients should sync message history and receipt state after reconnect; receipt events are best-effort realtime hints.
- Message, receipt, deletion, reaction and pinning events are written to the transactional outbox in the same transaction as their database changes. Dispatchers conditionally claim due events by matching the observed attempt count and an unprocessed state, increment attempts, and set a 30-second lease before publishing. The poll is bounded to 50 oldest due events per pass. A process-local guard prevents overlapping polls in one API instance; the database claim coordinates multiple instances.
- Failed publication, an unavailable Socket.IO server, an unsupported event type, or a failed processed-marker write leaves the event pending and schedules a bounded exponential retry (30 seconds initially, capped at 30 minutes). Unknown event types are deliberately not acknowledged, so a newer event is not silently discarded by an older server; operators should investigate repeated unsupported-event logs during mixed-version deployments.
- A crash after publication but before acknowledgement can produce a duplicate, and an expired lease can allow another worker to retry. This is at-least-once publication, not exactly-once delivery; clients deduplicate by stable event/message identifiers and sync durable state after reconnect.
- `DELETE /api/v1/conversations/:conversationId/messages/:messageId` is author-only. It atomically marks the message deleted, clears the stored ciphertext bytes, and publishes a content-free tombstone. Repeated deletion is idempotent; clients retain only the tombstone in history.
- Reactions are separate account-scoped metadata, not message edits: one emoji per account per message, with a strict server-side allowlist. `PUT` replaces the account's current reaction; `DELETE` removes it. Deleted messages cannot be reacted to. Reaction changes use the transactional outbox and contain no message content.
- Background push is intentionally deferred under the free-first policy. Realtime delivery requires an active connection; do not add provider credentials, paid services or content-bearing notifications as a shortcut.

- `GET /api/v1/conversations/:conversationId/messages/pinned` returns up to 100 active pinned message metadata records to current members; ciphertext and content are deliberately omitted. The mobile thread shows a compact pinned-message tray and metadata-only list.

## Message history pagination

- `GET /api/v1/conversations/:conversationId/messages` returns at most 50 messages and a `nextCursor` only when another page exists.
- The API reads 51 rows internally to distinguish a full final page from a page with more results; clients display only the first 50.
- Cursors use the stable `(createdAt, id)` ordering boundary rather than a mutable offset. New messages arriving after a page is read do not shift older pages, and equal timestamps remain deterministically ordered.
- Cursors are UUIDs and are validated at the HTTP boundary before reaching Prisma. The cursor must identify a message in the requested conversation; unknown or cross-conversation cursors are rejected.
- Equal timestamps are ordered by message UUID, and deletion tombstones remain in history with an empty ciphertext field so clients can preserve conversation continuity.

## Client pagination behavior

The Flutter API client exposes the server `nextCursor` through `MessagePage`. Conversation threads only show **Load older messages** while a next page exists, update that state after loading, and preserve the cursor-based history boundary. Existing list-returning API callers remain supported.


## Deletion cleanup

Message deletion is a single database transaction: the message ciphertext is cleared, pin state is removed, associated delivery/read receipts and reactions are deleted, and a tombstone event is written to the outbox. The tombstone remains available to history pagination so clients can reconcile deletions after reconnect without retaining the deleted message's auxiliary activity records.


## Editing text messages

- A sender can edit their own text message for up to 15 minutes after it was created.
- File/attachment messages and messages authored by other participants cannot be edited.
- Edits are serialized with membership and message deletion, re-check direct-chat blocks, and publish a `message:edited` outbox event for connected peers.


## Message search

Authenticated active members can search the current conversation's server-readable text. Searches are case-insensitive, limited to 2–80 characters and 50 newest matches, and exclude deleted messages, attachment metadata, and legacy encrypted payloads. Direct-conversation block rules apply to search.


Search results in the Flutter conversation view are selectable. Selecting a result pages backward through history (bounded to 30 pages per selection) and scrolls the matching message into view when it is found.
