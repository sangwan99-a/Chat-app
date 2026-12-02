# Message delivery and receipts

- PostgreSQL is the durable source of truth. Socket.IO events are notifications, never proof of delivery.
- Clients submit a receipt only after the encrypted envelope has been accepted by that device (delivered) or after the user has viewed the message (read).
- Receipt writes are authenticated, require active conversation membership, and reject receipts for messages sent by the same user.
- Receipt rows are unique per message and recipient account (not per device). A read on any device marks the message read for that account on all devices. A read receipt also sets deliveredAt; a later delivered event never clears readAt.
- The API stores no plaintext or content-derived read metadata. Clients should sync message history and receipt state after reconnect; receipt events are best-effort realtime hints.
- Message, receipt and deletion events are written to the transactional outbox in the same transaction as their database changes. Dispatch is at-least-once publication-attempt semantics; clients deduplicate and sync history after reconnect.
- `DELETE /api/v1/conversations/:conversationId/messages/:messageId` is author-only. It atomically marks the message deleted, clears the stored ciphertext bytes, and publishes a content-free tombstone. Repeated deletion is idempotent; clients retain only the tombstone in history.
- Reactions are separate account-scoped metadata, not message edits: one emoji per account per message, with a strict server-side allowlist. `PUT` replaces the account's current reaction; `DELETE` removes it. Deleted messages cannot be reacted to. Reaction changes use the transactional outbox and contain no message content.
- Background push is intentionally deferred under the free-first policy. Realtime delivery requires an active connection; do not add provider credentials, paid services or content-bearing notifications as a shortcut.

- `GET /api/v1/conversations/:conversationId/messages/pinned` returns up to 100 active pinned message metadata records to current members; ciphertext and content are deliberately omitted. The mobile thread shows a compact pinned-message tray and metadata-only list.
\n- Realtime pin/unpin events update the pinned tray on every connected member's client; deletion removes the message from that tray immediately. The tray remains capped at the API's 100-item window.\n