-- Public, one-time MLS KeyPackage relay. The server stores only opaque
-- serialized public protocol objects; private MLS material never belongs here.
CREATE TABLE "MlsKeyPackage" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "deviceId" UUID NOT NULL,
  "packageHash" CHAR(64) NOT NULL,
  "serializedPackage" BYTEA NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MlsKeyPackage_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MlsKeyPackage_packageHash_key" ON "MlsKeyPackage"("packageHash");
CREATE INDEX "MlsKeyPackage_deviceId_consumedAt_expiresAt_idx"
  ON "MlsKeyPackage"("deviceId", "consumedAt", "expiresAt");
ALTER TABLE "MlsKeyPackage" ADD CONSTRAINT "MlsKeyPackage_deviceId_fkey"
  FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE;
