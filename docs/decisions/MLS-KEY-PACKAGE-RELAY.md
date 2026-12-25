# MLS server KeyPackage relay

**Status: relay implementation added; not a complete MLS identity or trust system.**

The API now has an authenticated upload route for an active device and a one-time claim route for another authenticated client. The server stores only serialized public MLS KeyPackages and a SHA-256 deduplication hash. It does not receive MLS private keys or group secrets.

## Routes

- `POST /devices/:deviceId/mls-key-packages` — active installation/device only; accepts 1–20 Base64 packages, each no larger than 24 KiB after decoding. Packages expire after seven days.
- `GET /keys/:username/mls-key-package` — atomically claims one unexpired package for that user's active device. A package is consumed once.

## Security boundaries and limitations

- KeyPackages are public protocol objects, not proof that a user identity is trustworthy.
- This relay does not yet verify an MLS Credential, account/device attestation, signature proof-of-possession or a transparency log.
- The GET claim route must be called by an authenticated user; it intentionally returns no private material.
- A lost response after a successful claim can burn a package. The client should publish a replenishment batch; a future idempotent claim-token protocol can improve recovery.
- Existing Signal prekey routes remain separate and must not be passed to OpenMLS.
- No MLS group state, Welcome or application message is accepted by these endpoints.
- Message sending and attachment uploads remain fail-closed until the real client engine and secure stores are integrated and tested.
