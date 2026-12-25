-- Supports bounded per-device inventory checks and oldest-first claims.
-- Consumed packages are intentionally excluded to keep the active inventory
-- index compact as claim history is retained for retry recovery.
CREATE INDEX "MlsKeyPackage_unclaimed_device_created_idx"
  ON "MlsKeyPackage" ("deviceId", "createdAt")
  WHERE "consumedAt" IS NULL;
