-- Defense in depth: enforce protocol-relay bounds even if a future
-- application path bypasses DTO validation.
ALTER TABLE "MlsKeyPackage"
  ADD CONSTRAINT "MlsKeyPackage_serializedPackage_size_check"
    CHECK (octet_length("serializedPackage") BETWEEN 1 AND 24576),
  ADD CONSTRAINT "MlsKeyPackage_packageHash_format_check"
    CHECK ("packageHash" ~ '^[a-f0-9]{64}$');

ALTER TABLE "MlsRelayEvent"
  ADD CONSTRAINT "MlsRelayEvent_payload_size_check"
    CHECK (octet_length("payload") BETWEEN 1 AND 262144),
  ADD CONSTRAINT "MlsRelayEvent_epoch_nonnegative_check"
    CHECK ("epoch" >= 0),
  ADD CONSTRAINT "MlsRelayEvent_payloadSha256_format_check"
    CHECK ("payloadSha256" ~ '^[a-f0-9]{64}$');
