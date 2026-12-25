# MLS control-event relay

**Status: implementation added behind an explicit disabled-by-default feature flag. This is transport infrastructure, not an MLS implementation.**

The relay stores only opaque serialized MLS Welcome and Commit control messages. It does not parse MLS protocol messages, decrypt content, validate credentials, or establish group trust.

## API

- `POST /conversations/:conversationId/mls/events` publishes a Welcome or Commit event.
- `GET /conversations/:conversationId/mls/events?after=:eventId` reads a bounded page of events after a cursor.
- Both routes require a valid authenticated session and active conversation membership.
- Publishing additionally requires the sender device to belong to the authenticated active installation.
- Event payloads are canonical Base64, limited to 256 KiB, and checked against a SHA-256 digest.
- A unique client event ID per conversation prevents duplicate submissions. Identical retries return the original event; reusing an ID with different sender/content is rejected.
- Reads fetch one look-ahead row so a continuation cursor is returned only when another page exists.
- Expired-event cleanup drains at most ten 500-row batches per scheduler run.
- Events are retained for 30 days and pruned in bounded daily batches.

## Feature gates

- `MLS_RELAY_ENABLED` must be explicitly set to `true` to enable control-event transport. It defaults to disabled.
- `ATTACHMENTS_ENABLED=true` is no longer sufficient to enable attachments. `E2EE_PRODUCTION_READY=true` is also required.
- Do not set `E2EE_PRODUCTION_READY=true` until all mandatory gates in `E2EE-PRODUCTION-RELEASE-GATES.md` have been implemented, tested on all six targets and independently reviewed.

## Remaining cryptographic requirements

The API cannot determine whether arbitrary bytes are a valid authenticated MLS message. Only the client OpenMLS engine can authenticate Welcome/Commit messages and advance group epochs. This relay does not replace credential attestation, secure group-state persistence, message encryption, membership-change verification, or end-to-end interoperability testing. Application-message delivery remains disabled.
