# Message delivery and receipts

- PostgreSQL is the durable source of truth. Socket.IO events are notifications, never proof of delivery.
- Clients submit a receipt only after the encrypted envelope has been accepted by that device (delivered) or after the user has viewed the message (read).
- Receipt writes are authenticated, require active conversation membership, and reject receipts for messages sent by the same user.
- Receipt rows are unique per message and recipient. A read receipt also sets deliveredAt; a later delivered event never clears readAt.
- The API stores no plaintext or content-derived read metadata. Clients should sync message history and receipt state after reconnect; receipt events are best-effort realtime hints.
- This milestone does not yet add a transactional outbox, multi-device aggregation policy, or push notification delivery guarantees.
