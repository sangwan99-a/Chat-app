# Message pinning

- Members of direct conversations may pin or unpin messages.
- In groups, only owners and admins may pin or unpin messages.
- Deleted messages cannot be pinned.
- Pin state is message metadata only; ciphertext remains opaque and no message plaintext is stored or indexed.
- Pin changes are written through the transactional outbox and broadcast to active conversation rooms.
